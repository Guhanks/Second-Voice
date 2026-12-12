// POST /api/tts  { text, lang, style? } -> audio/wav   (style: 'calm' | 'story')
// Natural speech, used when the phone has no installed voice for the language,
// when Setup asks for it always, and for Story time.
//   1. Sarvam Bulbul (if SARVAM_API_KEY is set): voices made for Indian languages,
//      at ease with the English words elders mix in (OTP, KYC, parcel). Its own
//      quota, so stories don't use up Gemini's. 11 languages: not Assamese or Urdu.
//   2. Gemini TTS (same GEMINI_API_KEY): every other case, and whenever Sarvam fails.
// If both fail, the phone falls back to its own voice.
import { isLang } from '../src/lib/languages.js';

const SARVAM_URL = 'https://api.sarvam.ai/text-to-speech';
const SARVAM_MODEL = () => process.env.SARVAM_MODEL || 'bulbul:v3';
// bulbul:v3 speakers work in every language; unset = Sarvam's default for the model.
const SARVAM_SPEAKER = () => process.env.SARVAM_SPEAKER || undefined;
// App language -> Sarvam language code (Sarvam writes Odia as od-IN).
const SARVAM_LANGS = { en: 'en-IN', hi: 'hi-IN', ta: 'ta-IN', te: 'te-IN', kn: 'kn-IN', ml: 'ml-IN', bn: 'bn-IN', mr: 'mr-IN', gu: 'gu-IN', pa: 'pa-IN', or: 'od-IN' };
// Sarvam has no style prompt: the same feeling comes from pace and temperature.
const SARVAM_DELIVERY = {
  calm: { pace: 0.85, temperature: 0.4 }, // slow and steady for warnings
  story: { pace: 0.95, temperature: 0.7 }, // a little livelier, like someone telling it
};

const MODEL = () => process.env.GEMINI_TTS_MODEL || 'gemini-3.8-flash-lite-tts'; // "low latency" TTS model
const VOICE = () => process.env.GEMINI_TTS_VOICE || 'Sulafat'; // listed as "Warm"
const STYLE = 'calm, warm and reassuring, speaking slowly and clearly';
// Voices the app may ask for by name over HTTP. A fixed list, never free text from
// the request, so a caller can't steer the speech model.
export const STYLES = {
  calm: STYLE, // verdicts, questions, warnings
  // Story time, one paragraph at a time (the backup when the whole-story audio isn't ready).
  // Kept short: long style text makes Gemini's voice drift.
  story: 'warm, unhurried storytelling',
};
const MAX_TEXT = 600;

const fail = (status, error) => ({ status, body: { error } });

export async function tts(body) {
  const text = typeof body?.text === 'string' ? body.text.trim() : '';
  if (!text) return fail(400, 'missing_text');
  if (text.length > MAX_TEXT) return fail(413, 'text_too_long');
  if (body?.lang !== undefined && !isLang(body.lang)) return fail(400, 'bad_lang');
  if (body?.style !== undefined && !Object.hasOwn(STYLES, body.style)) return fail(400, 'bad_style');
  const style = body?.style ?? 'calm';
  if (process.env.SARVAM_API_KEY && SARVAM_LANGS[body?.lang]) {
    const out = await sarvam(text, body.lang, style);
    if (out.status === 200) return out;
    console.warn(`sarvam tts: ${out.body.error}, using Gemini TTS`);
  }
  return synthesize(text, { style: STYLES[style] }); // only the app's own styles and voice
}

/** Text -> speech with Sarvam Bulbul. Any failure is returned, never thrown. */
export async function sarvam(text, lang, style = 'calm') {
  let res;
  try {
    res = await fetch(SARVAM_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'api-subscription-key': process.env.SARVAM_API_KEY },
      body: JSON.stringify({
        text,
        language_code: SARVAM_LANGS[lang],
        model: SARVAM_MODEL(),
        speaker: SARVAM_SPEAKER(),
        ...SARVAM_DELIVERY[style],
        speech_sample_rate: 24000,
        output_audio_codec: 'wav',
        enable_preprocessing: true, // reads numbers and English words the way people say them
      }),
      signal: AbortSignal.timeout(8000), // usually well under a second; leaves time for Gemini TTS
    });
  } catch {
    return fail(504, 'upstream_unreachable');
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    if (res.status === 402) return fail(402, 'credits_used_up');
    if (res.status === 429) return fail(429, 'rate_limited');
    if (res.status === 401 || res.status === 403) return fail(503, 'not_configured');
    console.error('sarvam tts error', res.status, detail.slice(0, 500));
    return fail(502, 'upstream_error');
  }
  const data = await res.json().catch(() => null);
  const b64 = Array.isArray(data?.audios) ? data.audios[0] : null;
  if (typeof b64 !== 'string' || !b64) return fail(502, 'no_audio');
  return { status: 200, audio: Buffer.from(b64, 'base64'), type: 'audio/wav' };
}

/**
 * Text -> speech. `style` and `voice` are for internal tools only (e.g. the
 * eval script voicing test cases as elderly speakers), never set from HTTP.
 */
export function synthesize(text, { style = STYLE, voice = VOICE() } = {}) {
  return geminiSpeech({
    model: MODEL(),
    content: [{ type: 'text', text, annotations: [{ type: 'speech_metadata', style }] }],
    speechConfig: [{ voice }],
    timeoutMs: 20000,
  });
}

// Story time, voiced like a radio play: the whole story in one request (so the
// voice keeps its rhythm from start to end), on Google's expressive TTS model,
// with two voices: the storyteller and the scam caller.
const STORY_MODEL = () => process.env.GEMINI_STORY_TTS_MODEL || 'gemini-3.8-flash-tts';
const STORY_VOICES = () => ({
  narrator: process.env.GEMINI_STORY_VOICE || 'Sulafat', // "Warm"
  caller: process.env.GEMINI_CALLER_VOICE || 'Orus', // "Firm": the official-sounding scammer
});
// Short and the same on every turn: Google's advice, as long style text makes the voice drift.
const STORY_STYLES = { narrator: 'warm, unhurried storytelling', caller: 'firm, official, pushy' };

/**
 * One story -> one audio file.
 * @param {{who: 'narrator'|'caller', text: string}[]} lines in order; the text may
 *   hold Gemini's inline cues (<short pause>, <sigh>…)
 */
export function synthesizeStory(lines) {
  const voices = STORY_VOICES();
  const two = lines.some((l) => l.who === 'caller');
  return geminiSpeech({
    model: STORY_MODEL(),
    content: lines.map((l) => {
      const who = two && l.who === 'caller' ? 'caller' : 'narrator';
      return { type: 'text', text: l.text, annotations: [{ type: 'speech_metadata', ...(two && { speaker: who }), style: STORY_STYLES[who] }] };
    }),
    // One voice: a list. Two voices: an object naming each speaker.
    speechConfig: two
      ? { speakers: [{ speaker: 'narrator', voice: voices.narrator }, { speaker: 'caller', voice: voices.caller }] }
      : [{ voice: voices.narrator }],
    timeoutMs: 90000, // a two-minute story takes a while to voice; it is made once and kept
  });
}

async function geminiSpeech({ model, content, speechConfig, timeoutMs }) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return fail(503, 'not_configured');

  let res;
  try {
    res = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        model,
        input: [{ type: 'user_input', content }],
        response_format: { type: 'audio' }, // unary default: 24 kHz mono 16-bit WAV
        generation_config: { speech_config: speechConfig },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    return fail(504, 'upstream_unreachable');
  }

  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    if (res.status === 429) return fail(429, 'rate_limited');
    if (res.status === 401 || res.status === 403 || /API_KEY_INVALID|API key not valid/i.test(detail))
      return fail(503, 'not_configured');
    console.error('gemini tts error', model, res.status, detail.slice(0, 500));
    return fail(502, 'upstream_error');
  }

  const data = await res.json().catch(() => null);
  const audio = (data?.steps || [])
    .filter((s) => s?.type === 'model_output')
    .flatMap((s) => s.content || [])
    .filter((c) => c?.type === 'audio' && c.data)
    .pop();
  if (!audio) {
    console.error('gemini tts: no audio in response', JSON.stringify(data).slice(0, 500));
    return fail(502, 'no_audio');
  }
  return { status: 200, audio: Buffer.from(audio.data, 'base64'), type: audio.mime_type || 'audio/wav' };
}
