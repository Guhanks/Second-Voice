// Groq: the last resort, when every Gemini key is used up or failing (GROQ_API_KEY).
//   - Whisper turns a recording into text (whisper-large-v3, multilingual).
//   - gpt-oss answers in the same JSON shape Gemini would, from that text.
// The answer goes through the same validation and the same guardrails as Gemini's,
// so a fallback answer is never trusted more than the main one.
import { detectLanguage, isLang } from '../src/lib/languages.js';

const BASE = 'https://api.groq.com/openai/v1';
export const WHISPER_MODEL = 'whisper-large-v3'; // Groq: the one for "error-sensitive, multilingual"
// Both support strict JSON schemas on Groq; the second is tried if the first is busy.
export const CHAT_MODELS = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'];

export const hasGroq = () => Boolean(process.env.GROQ_API_KEY);
const fail = (status, error) => ({ status, body: { error } });
const auth = () => ({ authorization: `Bearer ${process.env.GROQ_API_KEY}` });

function failFor(status) {
  if (status === 429) return fail(429, 'rate_limited');
  if (status === 401 || status === 403) return fail(503, 'not_configured');
  if (status === 503 || status === 498) return fail(503, 'overloaded');
  return fail(502, 'upstream_error');
}

// Whisper may report the language as a code ("kn") or a name ("kannada").
const NAMES = {
  english: 'en', hindi: 'hi', tamil: 'ta', telugu: 'te', kannada: 'kn', malayalam: 'ml', bengali: 'bn', bangla: 'bn',
  marathi: 'mr', gujarati: 'gu', punjabi: 'pa', panjabi: 'pa', odia: 'or', oriya: 'or', assamese: 'as', urdu: 'ur',
};
const EXT = { 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/flac': 'flac', 'audio/aac': 'm4a' };

/**
 * Speech to text with Whisper.
 * @param {Buffer} audio @param {string} mime @param {string} [hint] the app's language, used only if Whisper reports none
 * @returns {Promise<{status:number, body:{transcript?:string, language?:string, error?:string}}>}
 */
export async function groqTranscribe(audio, mime = 'audio/wav', hint = 'en', timeoutMs = 10000) {
  if (!hasGroq()) return fail(503, 'not_configured');
  const type = String(mime).split(';')[0];
  const form = new FormData();
  form.append('file', new Blob([audio], { type }), `speech.${EXT[type] || 'wav'}`);
  form.append('model', WHISPER_MODEL);
  form.append('response_format', 'verbose_json');
  form.append('temperature', '0');
  let res;
  try {
    res = await fetch(`${BASE}/audio/transcriptions`, { method: 'POST', headers: auth(), body: form, signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    return fail(504, 'upstream_unreachable');
  }
  if (!res.ok) {
    console.error('groq whisper error', res.status, (await res.text().catch(() => '')).slice(0, 300));
    return failFor(res.status);
  }
  const data = await res.json().catch(() => null);
  const transcript = String(data?.text || '').replace(/\s+/g, ' ').trim();
  const said = String(data?.language || '').toLowerCase();
  const language = isLang(said) ? said : NAMES[said] || detectLanguage(transcript, hint);
  return { status: 200, body: { transcript, language } };
}

/** Gemini's responseSchema (OBJECT, STRING…) -> a strict JSON schema for Groq. */
export function toJsonSchema(s) {
  const type = String(s.type || '').toLowerCase();
  if (type === 'object') {
    const properties = Object.fromEntries(Object.entries(s.properties || {}).map(([k, v]) => [k, toJsonSchema(v)]));
    return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false };
  }
  if (type === 'array') return { type: 'array', items: toJsonSchema(s.items || { type: 'STRING' }) };
  return { type, ...(s.enum ? { enum: s.enum } : {}) };
}

/**
 * One JSON object from a Groq chat model, in Gemini's schema.
 * @returns {Promise<{status:number, body:object, model?:string}>}
 */
export async function groqJson({ system, text, schema, validate, timeoutMs = 10000 }) {
  if (!hasGroq()) return fail(503, 'not_configured');
  const deadline = Date.now() + timeoutMs;
  let last = fail(502, 'upstream_error');
  for (const model of CHAT_MODELS) {
    const left = deadline - Date.now();
    if (left < 1500) break;
    let res;
    try {
      res = await fetch(`${BASE}/chat/completions`, {
        method: 'POST',
        headers: { ...auth(), 'content-type': 'application/json' },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: text },
          ],
          temperature: 0.2,
          max_completion_tokens: 4096,
          response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema: toJsonSchema(schema) } },
        }),
        signal: AbortSignal.timeout(left),
      });
    } catch {
      last = fail(504, 'upstream_unreachable');
      continue;
    }
    if (!res.ok) {
      console.error('groq chat error', model, res.status, (await res.text().catch(() => '')).slice(0, 300));
      last = failFor(res.status);
      if (last.body.error === 'not_configured') return last; // a bad key: the other model won't help
      continue;
    }
    const data = await res.json().catch(() => null);
    let v;
    try {
      v = JSON.parse(data?.choices?.[0]?.message?.content || '');
    } catch {
      last = fail(502, 'bad_output');
      continue;
    }
    if (!v || typeof v !== 'object' || (validate && !validate(v))) {
      last = fail(502, 'bad_output');
      continue;
    }
    const u = data?.usage;
    return { status: 200, body: v, model, usage: u ? { in: u.prompt_tokens || 0, out: u.completion_tokens || 0 } : null };
  }
  return last;
}
