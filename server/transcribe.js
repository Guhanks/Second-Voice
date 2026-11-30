// POST /api/transcribe  { audio: base64, mime, lang } -> { transcript, language, model }
// Speech-to-text with Gemini. The browser's own recogniser must be told the
// language before the person speaks, so Tamil heard as "English" comes out as
// nonsense. Gemini hears the audio itself: it covers every app language,
// handles Tamil-English / Hindi-English mixing, and reports what was spoken.
import { LANG_CODES, LANGS, isLang } from '../src/lib/languages.js';
import { models, ENDPOINT, SAFETY } from './analyze.js';

// About 60 s of Opus audio at 24 kbps is ~180 KB, ~240 KB as base64. 2 MB leaves room
// for browsers that record at a higher bitrate.
export const MAX_AUDIO_B64 = 2 * 1024 * 1024;
const MIME_OK = /^audio\/(webm|ogg|mp4|mpeg|mp3|wav|x-wav|aac|flac|aiff)$/;
const FIRST_MODEL_TIMEOUT_MS = 12000;
const LATER_MODEL_TIMEOUT_MS = 7000;
const RETRYABLE = new Set(['upstream_unreachable', 'rate_limited', 'overloaded', 'upstream_error', 'not_found', 'bad_output']);

const PROMPT = `You transcribe short voice notes from elderly people in India describing a phone call they just received.

Write down exactly what the speaker says, word for word, in the language they speak. Do not translate, summarise, correct or add anything.
- Write each language in its own native script: Tamil in Tamil script, Hindi in Devanagari, Telugu in Telugu script, and so on. Never romanise an Indian language.
- People mix English words into Indian languages (bank, OTP, police, account, parcel, KYC). Keep such words as spoken; write them in Latin letters.
- "language" is the main language of the speech, one of: ${LANG_CODES.map((c) => `${c} (${LANGS[c].name})`).join(', ')}.
- If there is no clear speech (silence, noise, a TV in the background), return an empty transcript.`;

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    transcript: { type: 'STRING' },
    language: { type: 'STRING', enum: LANG_CODES },
  },
  required: ['transcript', 'language'],
  propertyOrdering: ['transcript', 'language'],
};

const fail = (status, error) => ({ status, body: { error } });

export async function transcribe(body) {
  const audio = typeof body?.audio === 'string' ? body.audio : '';
  const mime = typeof body?.mime === 'string' ? body.mime.split(';')[0].trim().toLowerCase() : '';
  const lang = isLang(body?.lang) ? body.lang : 'en';
  if (!audio) return fail(400, 'missing_audio');
  if (audio.length > MAX_AUDIO_B64) return fail(413, 'audio_too_long');
  if (!MIME_OK.test(mime)) return fail(400, 'bad_mime');

  const key = process.env.GEMINI_API_KEY;
  if (!key) return fail(503, 'not_configured');

  let last = fail(502, 'upstream_error');
  for (const [i, model] of models().entries()) {
    const out = await callModel(model, key, audio, mime, lang, i ? LATER_MODEL_TIMEOUT_MS : FIRST_MODEL_TIMEOUT_MS);
    if (out.status === 200) return { status: 200, body: { ...out.body, model } };
    last = out;
    if (!RETRYABLE.has(out.body.error)) break;
    console.warn(`transcribe: ${model} -> ${out.body.error}, trying next model`);
  }
  return last;
}

async function callModel(model, key, audio, mime, lang, timeoutMs) {
  // Transcription needs no reasoning; keep thinking as low as the model allows.
  const thinking = /^gemini-3/.test(model) ? { thinkingConfig: { thinkingLevel: 'low' } } : {};
  let res;
  try {
    res = await fetch(`${ENDPOINT}/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: PROMPT }] },
        contents: [
          {
            role: 'user',
            parts: [
              { inlineData: { mimeType: mime, data: audio } },
              { text: `The app's language setting is ${LANGS[lang].name}, but the speaker may use any language. Transcribe.` },
            ],
          },
        ],
        safetySettings: SAFETY,
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: SCHEMA,
          temperature: 0,
          maxOutputTokens: 4096,
          ...thinking,
        },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    return fail(504, 'upstream_unreachable');
  }

  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    if (res.status === 429) return fail(429, 'rate_limited');
    if (res.status === 503) return fail(503, 'overloaded');
    if (res.status === 404) return fail(502, 'not_found');
    if (res.status === 400 && /API_KEY_INVALID|API key not valid/i.test(detail)) return fail(503, 'not_configured');
    if (res.status === 401 || res.status === 403) return fail(503, 'not_configured');
    console.error('gemini transcribe error', res.status, detail.slice(0, 500));
    return fail(502, res.status === 400 ? 'bad_audio' : 'upstream_error');
  }

  const data = await res.json().catch(() => null);
  if (data?.promptFeedback?.blockReason) return fail(502, 'blocked');
  const cand = data?.candidates?.[0];
  if (!cand) return fail(502, 'bad_output');
  if (cand.finishReason && cand.finishReason !== 'STOP') return fail(502, 'bad_output');
  const text = (cand.content?.parts || [])
    .filter((p) => typeof p.text === 'string' && !p.thought)
    .map((p) => p.text)
    .join('');
  let v;
  try {
    v = JSON.parse(text);
  } catch {
    return fail(502, 'bad_output');
  }
  if (typeof v?.transcript !== 'string') return fail(502, 'bad_output');
  return {
    status: 200,
    body: { transcript: v.transcript.replace(/\s+/g, ' ').trim(), language: isLang(v.language) ? v.language : lang },
  };
}
