// POST /api/tts  { text, lang, style? } -> audio/wav   (style: 'calm' | 'story')
// Natural speech, used when the phone has no installed voice for the language,
// when Setup asks for it always, and for Story time.
//   1. Sarvam Bulbul (if SARVAM_API_KEY is set): voices made for Indian languages,
//      at ease with the English words elders mix in (OTP, KYC, parcel). Its own
//      quota, so stories don't use up Gemini's. 11 languages: not Assamese or Urdu.
//   2. Gemini TTS (same GEMINI_API_KEY): every other case, and whenever Sarvam fails.
// If both fail, the phone falls back to its own voice.
import { createHash } from 'node:crypto';
import { isLang, LANG_CODES } from '../src/lib/languages.js';
import { keys, t } from '../src/lib/i18n.js';
import { SCAMS } from '../src/lib/scams.js';
import { getDb, now } from './db.js';
import { geminiKeys, isResting, rejectKey, restKey } from './keys.js';
import { retryDelayMs } from './gemini.js';
import { SARVAM, SPEECH, STORY, STYLES } from '../ai/voices.js';

const SARVAM_URL = 'https://api.sarvam.ai/text-to-speech';
// Every voice, model and speaking style is set in ai/voices.js.
const SARVAM_MODEL = SARVAM.model;
const SARVAM_SPEAKER = SARVAM.speaker;
const SARVAM_LANGS = SARVAM.langs;
const SARVAM_DELIVERY = SARVAM.delivery;
const MODEL = SPEECH.model;
const VOICE = SPEECH.voice;
const STYLE = STYLES.calm;
export { STYLES };
const MAX_TEXT = 600;

const fail = (status, error) => ({ status, body: { error } });

export async function tts(body) {
  const text = typeof body?.text === 'string' ? body.text.trim() : '';
  if (!text) return fail(400, 'missing_text');
  if (text.length > MAX_TEXT) return fail(413, 'text_too_long');
  if (body?.lang !== undefined && !isLang(body.lang)) return fail(400, 'bad_lang');
  if (body?.style !== undefined && !Object.hasOwn(STYLES, body.style)) return fail(400, 'bad_style');
  const style = body?.style ?? 'calm';
  // The app's own phrases and stories are voiced once and replayed: the free voice
  // quota is small, and "How are you feeling today?" is asked every day.
  const key = cacheable(text, style) ? cacheKey(text, body?.lang, style) : null;
  const hit = key && cacheGet(key);
  if (hit) return hit;
  let out = null;
  if (process.env.SARVAM_API_KEY && SARVAM_LANGS[body?.lang]) {
    out = await sarvam(text, body.lang, style);
    if (out.status !== 200) console.warn(`sarvam tts: ${out.body.error}, using Gemini TTS`);
  }
  if (out?.status !== 200) out = await synthesize(text, { style: STYLES[style] }); // only the app's own styles and voice
  if (key && out.status === 200) cachePut(key, out);
  return out;
}

// ---- Voice cache -------------------------------------------------------------
// Only text that is the same for everyone: the app's own phrases (with no name
// filled in) and its scam warnings, in every language, and story paragraphs. A
// verdict about someone's call or a family message is never kept.
let phrases = null;
function cacheable(text, style) {
  if (style === 'story') return true;
  if (!phrases) {
    phrases = new Set();
    for (const lang of LANG_CODES) for (const k of keys()) phrases.add(t(lang, k).trim());
    for (const s of SCAMS) for (const said of Object.values(s.say || {})) phrases.add(said.trim());
  }
  return phrases.has(text);
}
const cacheKey = (text, lang, style) =>
  createHash('sha256')
    .update(JSON.stringify([process.env.SARVAM_API_KEY ? [SARVAM_MODEL(), SARVAM_SPEAKER()] : null, MODEL(), VOICE(), STYLES[style], lang || '', text]))
    .digest('hex');
const CACHE_MAX = 400; // ~100 MB of short phrases at most
function cacheGet(k) {
  try {
    const row = getDb().prepare('SELECT audio, type FROM tts_cache WHERE k = ?').get(k);
    return row ? { status: 200, audio: Buffer.from(row.audio), type: row.type } : null;
  } catch {
    return null; // the cache must never cost anyone their voice
  }
}
function cachePut(k, out) {
  try {
    const db = getDb();
    db.prepare('INSERT OR REPLACE INTO tts_cache (k, audio, type, created_at) VALUES (?, ?, ?, ?)').run(k, out.audio, out.type, now());
    db.prepare('DELETE FROM tts_cache WHERE k NOT IN (SELECT k FROM tts_cache ORDER BY created_at DESC LIMIT ?)').run(CACHE_MAX);
  } catch {
    /* keep going without the cache */
  }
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
const STORY_MODEL = STORY.model;
const STORY_VOICES = () => ({ narrator: STORY.narrator(), caller: STORY.caller() });
const STORY_STYLES = STORY.styles; // short and the same on every turn (long style text makes the voice drift)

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

// Each key in turn: one whose voice quota is used up rests (keys.js) and the next answers.
async function geminiSpeech({ model, ...req }) {
  const keys = geminiKeys();
  if (!keys.length) return fail(503, 'not_configured');
  const ready = keys.filter((k) => !isResting(k, model));
  if (!ready.length) return fail(429, 'rate_limited'); // all used up: the phone speaks instead, at once
  let last = fail(502, 'upstream_error');
  for (const key of ready) {
    last = await geminiSpeechWith(key, { model, ...req });
    if (last.status === 200) return last;
    if (last.body.error === 'rate_limited') restKey(key, model, last.retryMs || 60000);
    else if (last.body.error === 'not_configured') rejectKey(key);
    else return last; // not a key problem: another key won't help
  }
  return last;
}

async function geminiSpeechWith(key, { model, content, speechConfig, timeoutMs }) {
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
    if (res.status === 429) return { ...fail(429, 'rate_limited'), retryMs: retryDelayMs(detail) };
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
