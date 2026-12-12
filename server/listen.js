// POST /api/listen?mode=describe|yesno|checkin|callguard&lang=<hint>&q=<question>&ctx=<notes>
// Body: the user's voice as 16 kHz mono WAV (audio/wav), recorded in the browser.
// One Gemini call hears the audio directly: it transcribes, detects the language
// from the speech itself (no one has to pick a language), judges clarity, and,
// in describe mode, returns the scam verdict. Nothing is stored.
// callguard: a few seconds of a live speakerphone call (both voices), judged
// against notes from the earlier part of the same call (`ctx`, kept by the phone).
import { LANGS, LANG_CODES, isLang } from '../src/lib/languages.js';
import { parseYesNo } from '../src/lib/yesno.js';
import { AUDIO_ADDENDUM, CALLGUARD_PROMPT, CHECKIN_PROMPT, SYSTEM_PROMPT, YESNO_PROMPT } from './prompt.js';
import { fail, generateJson } from './gemini.js';
import { VERDICT_PROPS, finishVerdict, isVerdict } from './analyze.js';
import { AUTHORITY, KEYWORD_FLOOR_SCORE, keywordCheck } from '../ai/guardrails.js';

/**
 * A shortcut ("tell me a story", "call my son") is taken only when nothing in what was
 * said could be a scam. Any doubt and it is a scam check, whatever the model said.
 */
export function routeIntent(v) {
  const t = String(v.transcript || '');
  const command = INTENTS.includes(v.intent) && v.intent !== 'check';
  const calm =
    v.clarity === 'clear' &&
    v.risk === 'safe' &&
    (!v.scam_type || v.scam_type === 'none') &&
    t.length <= 160 && // a request is short; a story about a call is not
    !AUTHORITY.test(t) &&
    keywordCheck(t).score === 0; // not one high-risk word (police, OTP, money, parcel…)
  return command && calm ? v.intent : 'check';
}

export const MAX_AUDIO_BYTES = 4 * 1024 * 1024; // ~2 min of 16 kHz mono 16-bit
const MIN_AUDIO_BYTES = 44 + 3200; // header + 0.1 s

const LISTEN_KEYS = ['transcript', 'language', 'clarity', 'intent', ...Object.keys(VERDICT_PROPS)];
// Voice shortcuts the elder can ask for instead of a check, in the same answer (no
// second AI call, so a real scam check is never slowed down). See routeIntent().
export const INTENTS = ['check', 'story', 'call_family', 'listen_call', 'checkin'];
const LISTEN_SCHEMA = {
  type: 'OBJECT',
  properties: {
    transcript: { type: 'STRING' },
    language: { type: 'STRING', enum: LANG_CODES },
    clarity: { type: 'STRING', enum: ['clear', 'unclear'] },
    intent: { type: 'STRING', enum: INTENTS },
    ...VERDICT_PROPS,
  },
  required: LISTEN_KEYS,
  propertyOrdering: LISTEN_KEYS,
};

const YESNO_SCHEMA = {
  type: 'OBJECT',
  properties: {
    answer: { type: 'STRING', enum: ['yes', 'no', 'unclear'] },
    transcript: { type: 'STRING' },
    language: { type: 'STRING', enum: LANG_CODES },
  },
  required: ['answer', 'transcript', 'language'],
  propertyOrdering: ['answer', 'transcript', 'language'],
};

const CHECKIN_KEYS = ['transcript', 'language', 'clarity', 'mood', 'needs_help', 'scam_worry', 'note', 'spoken_reply'];
const CHECKIN_SCHEMA = {
  type: 'OBJECT',
  properties: {
    transcript: { type: 'STRING' },
    language: { type: 'STRING', enum: LANG_CODES },
    clarity: { type: 'STRING', enum: ['clear', 'unclear'] },
    mood: { type: 'STRING', enum: ['well', 'okay', 'unwell', 'unclear'] },
    needs_help: { type: 'BOOLEAN' },
    scam_worry: { type: 'BOOLEAN' }, // they spoke of a call or message that may be a scam
    note: { type: 'STRING' },
    spoken_reply: { type: 'STRING' },
  },
  required: CHECKIN_KEYS,
  propertyOrdering: CHECKIN_KEYS,
};

const GUARD_KEYS = [
  'transcript', 'clarity', 'caller_language', 'elder_language', 'caller_claims', 'caller_wants',
  'risk', 'scam_type', 'reason', 'summary', 'spoken_reply', 'reply_language',
];
const CALLGUARD_SCHEMA = {
  type: 'OBJECT',
  properties: {
    transcript: { type: 'STRING' },
    clarity: { type: 'STRING', enum: ['clear', 'unclear'] },
    caller_language: { type: 'STRING', enum: LANG_CODES },
    elder_language: { type: 'STRING', enum: LANG_CODES },
    caller_claims: { type: 'STRING' },
    caller_wants: { type: 'STRING' },
    ...VERDICT_PROPS,
  },
  required: GUARD_KEYS,
  propertyOrdering: GUARD_KEYS,
};
export const MAX_GUARD_NOTES = 600;

/** A real RIFF/WAVE file, not arbitrary bytes. */
export function isWav(buf) {
  return (
    Buffer.isBuffer(buf) &&
    buf.length >= 44 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WAVE'
  );
}

/**
 * @param {{audio: Buffer, params: URLSearchParams | Record<string,string>, viewer?: object}} input
 *   viewer: who is asking (a paired phone sees its own demo's Scam Number Network)
 */
export async function listen({ audio, params, viewer = {} } = {}) {
  const get = (k) => (params instanceof URLSearchParams ? params.get(k) : params?.[k]) ?? undefined;
  if (!isWav(audio)) return fail(400, 'missing_audio');
  if (audio.length > MAX_AUDIO_BYTES) return fail(413, 'audio_too_long');
  if (audio.length < MIN_AUDIO_BYTES) return fail(400, 'audio_too_short');

  const mode = ['yesno', 'checkin', 'callguard'].includes(get('mode')) ? get('mode') : 'describe';
  const hint = isLang(get('lang')) ? get('lang') : null;
  const inline = { inlineData: { mimeType: 'audio/wav', data: audio.toString('base64') } };

  if (mode === 'yesno') {
    const question = String(get('q') || '').slice(0, 300);
    const out = await generateJson({
      tag: 'listen:yesno',
      system: YESNO_PROMPT,
      parts: [{ text: `The question asked: "${question}"` }, inline],
      schema: YESNO_SCHEMA,
      validate: (v) => ['yes', 'no', 'unclear'].includes(v.answer),
      firstTimeoutMs: 9000,
      laterTimeoutMs: 6000,
      hedgeMs: 3500, // a yes/no answer should feel instant
    });
    if (out.status !== 200) return out;
    const v = out.body;
    // Belt and braces for consent: a "no" word anywhere in what they said wins.
    if (parseYesNo(v.transcript || '') === 'no') v.answer = 'no';
    if (!isLang(v.language)) v.language = hint || 'en';
    return { status: 200, body: v };
  }

  if (mode === 'checkin') {
    const out = await generateJson({
      tag: 'listen:checkin',
      system: CHECKIN_PROMPT,
      parts: [
        { text: `Language hint (may be wrong): ${hint ? `${hint} (${LANGS[hint].name})` : 'none'}` },
        inline,
      ],
      schema: CHECKIN_SCHEMA,
      validate: (v) => ['well', 'okay', 'unwell', 'unclear'].includes(v.mood) && typeof v.spoken_reply === 'string',
      firstTimeoutMs: 12000,
      laterTimeoutMs: 8000,
    });
    if (out.status !== 200) return out;
    const v = out.body;
    if (!isLang(v.language)) v.language = hint || 'en';
    if (v.clarity !== 'clear') v.mood = 'unclear';
    v.needs_help = v.needs_help === true;
    // High-risk words (OTP, arrest, AnyDesk…) always count, whatever the model says.
    v.scam_worry = v.clarity === 'clear' && (v.scam_worry === true || keywordCheck(v.transcript || '').score >= KEYWORD_FLOOR_SCORE);
    return { status: 200, body: v };
  }

  if (mode === 'callguard') return callGuard(inline, hint, String(get('ctx') || '').slice(0, MAX_GUARD_NOTES), viewer);

  const out = await generateJson({
    tag: 'listen:describe',
    system: SYSTEM_PROMPT + AUDIO_ADDENDUM,
    parts: [
      { text: `Language hint from family setup (may be wrong): ${hint ? `${hint} (${LANGS[hint].name})` : 'none'}` },
      inline,
    ],
    schema: LISTEN_SCHEMA,
    validate: (v) => isVerdict(v) && typeof v.transcript === 'string' && ['clear', 'unclear'].includes(v.clarity),
    // Audio takes longer than text. Total stays under the client's 32 s.
    firstTimeoutMs: 14000,
    laterTimeoutMs: 8000,
  });
  if (out.status !== 200) return out;
  const v = out.body;
  if (!isLang(v.language)) v.language = hint || 'en';
  if (!isLang(v.reply_language)) v.reply_language = v.language;
  if (!v.transcript.trim()) v.clarity = 'unclear';
  v.intent = routeIntent(v);
  return { status: 200, body: finishVerdict(v, v.transcript, { engine: 'audio', viewer, clear: v.clarity === 'clear' }) };
}

async function callGuard(inline, hint, notes, viewer) {
  const out = await generateJson({
    tag: 'listen:callguard',
    system: CALLGUARD_PROMPT,
    parts: [
      { text: `Elder's language hint (may be wrong): ${hint ? `${hint} (${LANGS[hint].name})` : 'none'}` },
      // The notes are the app's own summary of earlier audio: still call content, so fenced.
      { text: `<earlier_notes>\n${notes || 'This is the start of the recording.'}\n</earlier_notes>` },
      inline,
    ],
    schema: CALLGUARD_SCHEMA,
    validate: (v) => isVerdict(v) && typeof v.transcript === 'string' && ['clear', 'unclear'].includes(v.clarity),
    // The call is live: a slow answer is worth less than the next window. Total under the client's 25 s.
    firstTimeoutMs: 12000,
    laterTimeoutMs: 9000,
    hedgeMs: 4000, // a live call: every second counts
  });
  if (out.status !== 200) return out;
  const v = out.body;
  if (!isLang(v.elder_language)) v.elder_language = hint || 'en';
  if (!isLang(v.caller_language)) v.caller_language = v.elder_language;
  if (!isLang(v.reply_language)) v.reply_language = v.elder_language;
  for (const k of ['caller_claims', 'caller_wants', 'summary', 'reason']) v[k] = String(v[k] || '').slice(0, 400);
  if (!v.transcript.trim()) v.clarity = 'unclear';
  const judged = finishVerdict(v, v.transcript, { engine: 'callguard', viewer, clear: v.clarity === 'clear' });
  // Too little heard to act on: never tell a caller off (or the elder to hang up) on a guess.
  if (v.clarity !== 'clear' && judged.risk === 'scam') {
    judged.risk = 'suspicious';
    judged.trace.rules.push({ id: 'guard_unclear', result: 'lowered' });
  }
  return { status: 200, body: judged };
}
