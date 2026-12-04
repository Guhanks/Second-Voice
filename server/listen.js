// POST /api/listen?mode=describe|yesno&lang=<hint>&q=<question>
// Body: the user's voice as 16 kHz mono WAV (audio/wav), recorded in the browser.
// One Gemini call hears the audio directly: it transcribes, detects the language
// from the speech itself (no one has to pick a language), judges clarity, and,
// in describe mode, returns the scam verdict. Nothing is stored.
import { LANGS, LANG_CODES, isLang } from '../src/lib/languages.js';
import { parseYesNo } from '../src/lib/yesno.js';
import { AUDIO_ADDENDUM, CHECKIN_PROMPT, SYSTEM_PROMPT, YESNO_PROMPT } from './prompt.js';
import { fail, generateJson } from './gemini.js';
import { VERDICT_PROPS, applyAuthorityFloor, isVerdict } from './analyze.js';

export const MAX_AUDIO_BYTES = 4 * 1024 * 1024; // ~2 min of 16 kHz mono 16-bit
const MIN_AUDIO_BYTES = 44 + 3200; // header + 0.1 s

const LISTEN_KEYS = ['transcript', 'language', 'clarity', ...Object.keys(VERDICT_PROPS)];
const LISTEN_SCHEMA = {
  type: 'OBJECT',
  properties: {
    transcript: { type: 'STRING' },
    language: { type: 'STRING', enum: LANG_CODES },
    clarity: { type: 'STRING', enum: ['clear', 'unclear'] },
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

const CHECKIN_KEYS = ['transcript', 'language', 'clarity', 'mood', 'needs_help', 'note', 'spoken_reply'];
const CHECKIN_SCHEMA = {
  type: 'OBJECT',
  properties: {
    transcript: { type: 'STRING' },
    language: { type: 'STRING', enum: LANG_CODES },
    clarity: { type: 'STRING', enum: ['clear', 'unclear'] },
    mood: { type: 'STRING', enum: ['well', 'okay', 'unwell', 'unclear'] },
    needs_help: { type: 'BOOLEAN' },
    note: { type: 'STRING' },
    spoken_reply: { type: 'STRING' },
  },
  required: CHECKIN_KEYS,
  propertyOrdering: CHECKIN_KEYS,
};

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
 * @param {{audio: Buffer, params: URLSearchParams | Record<string,string>}} input
 */
export async function listen({ audio, params } = {}) {
  const get = (k) => (params instanceof URLSearchParams ? params.get(k) : params?.[k]) ?? undefined;
  if (!isWav(audio)) return fail(400, 'missing_audio');
  if (audio.length > MAX_AUDIO_BYTES) return fail(413, 'audio_too_long');
  if (audio.length < MIN_AUDIO_BYTES) return fail(400, 'audio_too_short');

  const mode = ['yesno', 'checkin'].includes(get('mode')) ? get('mode') : 'describe';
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
    return { status: 200, body: v };
  }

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
  return { status: 200, body: v.clarity === 'clear' ? applyAuthorityFloor(v, v.transcript) : v };
}
