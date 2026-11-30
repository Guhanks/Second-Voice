// POST /api/analyze  { transcript, lang } -> strict JSON verdict.
// The single LLM call that is the whole detection layer, on the Google Gemini
// API free tier (key from https://aistudio.google.com/apikey, no billing needed).
import { LANGS, LANG_CODES, isLang } from '../src/lib/languages.js';
import { t } from '../src/lib/i18n.js';
import { SCAM_TYPES, SYSTEM_PROMPT } from './prompt.js';

// A caller claiming official authority can never be verified by phone, so such a
// call is never "safe", whatever a (possibly fallback) model says. Enforced in code.
const AUTHORITY =
  /\b(bank|police|cbi|customs|court|rbi|trai|government|income tax|ed officer)\b|बैंक|बँक|पुलिस|पोलीस|सरकार|போலீஸ்|பேங்க்|வங்கி|పోలీస్|బ్యాంక్|ಪೊಲೀಸ್|ಬ್ಯಾಂಕ್|പോലീസ്|ബാങ്ക്|পুলিশ|পুলিচ|ব্যাংক|বেংক|પોલીસ|બેંક|ਪੁਲਿਸ|ਬੈਂਕ|ପୋଲିସ|ବ୍ୟାଙ୍କ|پولیس|بینک/i;

export function applyAuthorityFloor(v, transcript) {
  if (v.risk !== 'safe' || !AUTHORITY.test(transcript)) return v;
  const lang = isLang(v.reply_language) ? v.reply_language : 'en';
  return {
    ...v,
    risk: 'suspicious',
    reason: `${v.reason} (Raised to suspicious: the caller claimed to be an official body, which cannot be verified by phone.)`,
    spoken_reply: t(lang, 'fbSuspicious'),
  };
}

// Free-tier models are sometimes overloaded ("503 high demand"). Try them in
// order until one answers. 3.6 Flash first: in testing on 30 Nov 2026 it passed
// the eval, usually in about 2 s, while 3.8 Flash was overloaded on every request.
// GEMINI_MODEL (if set) goes first.
const FALLBACK_MODELS = ['gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'];
export const models = () => [...new Set([process.env.GEMINI_MODEL, ...FALLBACK_MODELS].filter(Boolean))];
export const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';
const MAX_TRANSCRIPT = 4000;
// The elder is waiting. The first model gets the most time (it answered in
// 2-12 s in testing); later ones get less. Total stays under the client's 26 s.
const FIRST_MODEL_TIMEOUT_MS = 11000;
const LATER_MODEL_TIMEOUT_MS = 6000;
const RETRYABLE = new Set([
  'upstream_unreachable',
  'rate_limited',
  'overloaded',
  'upstream_error',
  'not_found',
  'bad_output',
  'truncated',
]);

// Gemini structured output (OpenAPI-style schema subset).
const VERDICT_SCHEMA = {
  type: 'OBJECT',
  properties: {
    risk: { type: 'STRING', enum: ['safe', 'suspicious', 'scam'] },
    scam_type: { type: 'STRING', enum: SCAM_TYPES },
    reason: { type: 'STRING' },
    summary: { type: 'STRING' },
    spoken_reply: { type: 'STRING' },
    reply_language: { type: 'STRING', enum: LANG_CODES },
  },
  required: ['risk', 'scam_type', 'reason', 'summary', 'spoken_reply', 'reply_language'],
  propertyOrdering: ['risk', 'scam_type', 'reason', 'summary', 'spoken_reply', 'reply_language'],
};

// Victims describe threats, drugs and arrests; don't let default filters block
// the very descriptions we need to judge. Only clearly high-harm output is blocked.
export const SAFETY = [
  'HARM_CATEGORY_HARASSMENT',
  'HARM_CATEGORY_HATE_SPEECH',
  'HARM_CATEGORY_SEXUALLY_EXPLICIT',
  'HARM_CATEGORY_DANGEROUS_CONTENT',
].map((category) => ({ category, threshold: 'BLOCK_ONLY_HIGH' }));

const fail = (status, error) => ({ status, body: { error } });

export async function analyze(body) {
  const transcript = typeof body?.transcript === 'string' ? body.transcript.trim() : '';
  const lang = isLang(body?.lang) ? body.lang : 'en';
  if (!transcript) return fail(400, 'missing_transcript');
  if (transcript.length > MAX_TRANSCRIPT) return fail(413, 'transcript_too_long');

  const key = process.env.GEMINI_API_KEY;
  if (!key) return fail(503, 'not_configured');

  let last = fail(502, 'upstream_error');
  for (const [i, model] of models().entries()) {
    const out = await callModel(model, key, transcript, lang, i ? LATER_MODEL_TIMEOUT_MS : FIRST_MODEL_TIMEOUT_MS);
    if (out.status === 200) return { status: 200, body: { ...applyAuthorityFloor(out.body, transcript), model } };
    last = out;
    if (!RETRYABLE.has(out.body.error)) break; // bad key, blocked content, etc.: another model won't help
    console.warn(`analyze: ${model} -> ${out.body.error}, trying next model`);
  }
  return last;
}

async function callModel(model, key, transcript, lang, timeoutMs) {
  // Gemini 3 models take a thinking level; "low" keeps the spoken answer near 10 s.
  // ("minimal" is rejected by 3.8 Flash.) Older models don't get this field.
  const thinking = /^gemini-3/.test(model) ? { thinkingConfig: { thinkingLevel: 'low' } } : {};

  let res;
  try {
    res = await fetch(`${ENDPOINT}/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [
          {
            role: 'user',
            parts: [
              { text: `Session language: ${lang} (${LANGS[lang].name})\n\n<transcript>\n${transcript}\n</transcript>` },
            ],
          },
        ],
        safetySettings: SAFETY,
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: VERDICT_SCHEMA,
          temperature: 0.2,
          maxOutputTokens: 4096,
          ...thinking,
        },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    return fail(504, 'upstream_unreachable'); // network error or timeout
  }

  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    if (res.status === 429) return fail(429, 'rate_limited'); // free-tier quota used up
    if (res.status === 503) return fail(503, 'overloaded'); // "high demand", usually temporary
    if (res.status === 404) return fail(502, 'not_found'); // model not available to this key
    if (res.status === 400 && /API_KEY_INVALID|API key not valid/i.test(detail)) return fail(503, 'not_configured');
    if (res.status === 401 || res.status === 403) return fail(503, 'not_configured');
    console.error('gemini error', res.status, detail.slice(0, 500));
    return fail(502, 'upstream_error');
  }

  const data = await res.json().catch(() => null);
  if (data?.promptFeedback?.blockReason) return fail(502, 'blocked');
  const cand = data?.candidates?.[0];
  if (!cand) return fail(502, 'bad_output');
  if (cand.finishReason === 'MAX_TOKENS') return fail(502, 'truncated');
  if (cand.finishReason && cand.finishReason !== 'STOP') return fail(502, 'blocked');

  // Thinking models may return thought parts; the answer is the non-thought text.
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
  if (!['safe', 'suspicious', 'scam'].includes(v?.risk) || typeof v.spoken_reply !== 'string' || !v.spoken_reply)
    return fail(502, 'bad_output');
  if (!isLang(v.reply_language)) v.reply_language = lang;
  return { status: 200, body: v };
}
