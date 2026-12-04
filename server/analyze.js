// POST /api/analyze  { transcript, lang } -> strict JSON verdict.
// Used when the transcript came from the browser's own speech recognition
// (the fallback path) or from demo mode. Recorded audio goes to /api/listen.
import { LANGS, LANG_CODES, isLang } from '../src/lib/languages.js';
import { t } from '../src/lib/i18n.js';
import { SCAM_TYPES, SYSTEM_PROMPT } from './prompt.js';
import { fail, generateJson } from './gemini.js';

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
    // Gentle, not alarming: it may well be a genuine call, we just can't verify it.
    spoken_reply: t(lang, 'authUnsure'),
  };
}

const MAX_TRANSCRIPT = 4000;

// The verdict fields shared by /api/analyze and /api/listen.
export const VERDICT_PROPS = {
  risk: { type: 'STRING', enum: ['safe', 'suspicious', 'scam'] },
  scam_type: { type: 'STRING', enum: SCAM_TYPES },
  reason: { type: 'STRING' },
  summary: { type: 'STRING' },
  spoken_reply: { type: 'STRING' },
  reply_language: { type: 'STRING', enum: LANG_CODES },
};
const VERDICT_KEYS = Object.keys(VERDICT_PROPS);

const VERDICT_SCHEMA = {
  type: 'OBJECT',
  properties: VERDICT_PROPS,
  required: VERDICT_KEYS,
  propertyOrdering: VERDICT_KEYS,
};

export const isVerdict = (v) =>
  ['safe', 'suspicious', 'scam'].includes(v?.risk) && typeof v.spoken_reply === 'string' && v.spoken_reply.length > 0;

export async function analyze(body) {
  const transcript = typeof body?.transcript === 'string' ? body.transcript.trim() : '';
  const lang = isLang(body?.lang) ? body.lang : 'en';
  if (!transcript) return fail(400, 'missing_transcript');
  if (transcript.length > MAX_TRANSCRIPT) return fail(413, 'transcript_too_long');

  const out = await generateJson({
    tag: 'analyze',
    system: SYSTEM_PROMPT,
    parts: [{ text: `Session language: ${lang} (${LANGS[lang].name})\n\n<transcript>\n${transcript}\n</transcript>` }],
    schema: VERDICT_SCHEMA,
    validate: isVerdict,
    // The elder is waiting: the first model gets the most time (it answered in
    // 2-12 s in testing), later ones less. Total stays under the client's 26 s.
    firstTimeoutMs: 11000,
    laterTimeoutMs: 6000,
  });
  if (out.status !== 200) return out;
  const v = out.body;
  if (!isLang(v.reply_language)) v.reply_language = lang;
  return { status: 200, body: applyAuthorityFloor(v, transcript) };
}
