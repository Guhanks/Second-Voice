// POST /api/tts  { text, lang } -> audio/wav
// Natural speech from Gemini TTS (free tier, same GEMINI_API_KEY), used when the
// phone has no installed voice for the language, or when Setup asks for it always.
// Gemini TTS auto-detects the language; it covers every app language except Urdu.
import { isLang } from '../src/lib/languages.js';

const MODEL = () => process.env.GEMINI_TTS_MODEL || 'gemini-3.8-flash-lite-tts'; // "low latency" TTS model
const VOICE = () => process.env.GEMINI_TTS_VOICE || 'Sulafat'; // listed as "Warm"
const STYLE = 'calm, warm and reassuring, speaking slowly and clearly';
const MAX_TEXT = 600;

const fail = (status, error) => ({ status, body: { error } });

export async function tts(body) {
  const text = typeof body?.text === 'string' ? body.text.trim() : '';
  if (!text) return fail(400, 'missing_text');
  if (text.length > MAX_TEXT) return fail(413, 'text_too_long');
  if (body?.lang !== undefined && !isLang(body.lang)) return fail(400, 'bad_lang');
  return synthesize(text); // the HTTP route always uses the app's own calm style and voice
}

/**
 * Text -> speech. `style` and `voice` are for internal tools only (e.g. the
 * eval script voicing test cases as elderly speakers), never set from HTTP.
 */
export async function synthesize(text, { style = STYLE, voice = VOICE() } = {}) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return fail(503, 'not_configured');

  let res;
  try {
    res = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        model: MODEL(),
        input: [
          {
            type: 'user_input',
            content: [{ type: 'text', text, annotations: [{ type: 'speech_metadata', style }] }],
          },
        ],
        response_format: { type: 'audio' }, // unary default: 24 kHz mono 16-bit WAV
        generation_config: { speech_config: [{ voice }] },
      }),
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    return fail(504, 'upstream_unreachable');
  }

  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    if (res.status === 429) return fail(429, 'rate_limited');
    if (res.status === 401 || res.status === 403 || /API_KEY_INVALID|API key not valid/i.test(detail))
      return fail(503, 'not_configured');
    console.error('gemini tts error', res.status, detail.slice(0, 500));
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
