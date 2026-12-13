// POST /api/family/setup-fill  { audio: base64, mime, lang } or { text, lang }
//   -> { transcript, fields: { memberName, phone, elderName, elderLang, elderPhone }, unsure: [...], source, model }
//
// Family sign-up by voice: "I'm Priya, my number is 98765 43210, I call my mother
// Amma, she speaks Tamil, her number is 98765 01234" fills the whole form.
//
// 1. Speech to text: transcribe() (every Gemini key, then Whisper on Groq).
// 2. The AI places the details into the fields (ai/prompts/family-setup.md).
// 3. Our rules check every field the AI gives back, so it can't invent anything:
//    - a phone number must be a valid Indian mobile AND its digits must have been said;
//    - the parent's number can't be the member's own;
//    - the language must be one of the app's 13, and one the speaker named if they named any;
//    - a name not found in what was said is kept but marked "check this".
// 4. If the AI fails (no key, every model busy), the same rules read the transcript
//    on their own: numbers, "my name is…", "I call her…", kinship words, language names.
// Nothing is stored: the household is only created when the person presses Continue.
import { LANG_CODES, LANGS, isLang } from '../src/lib/languages.js';
import { generateJson } from './gemini.js';
import { transcribe, MAX_AUDIO_B64 } from './transcribe.js';
import { PROMPTS } from '../ai/prompts.js';
import { ASSISTANT } from '../ai/assistant.js';

export { MAX_AUDIO_B64 };
const MAX_TEXT = 1000;
const FIELDS = ['memberName', 'phone', 'elderName', 'elderLang', 'elderPhone'];

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    member_name: { type: 'STRING' },
    member_phone: { type: 'STRING' },
    elder_name: { type: 'STRING' },
    elder_language: { type: 'STRING', enum: [...LANG_CODES, 'unknown'] },
    elder_phone: { type: 'STRING' },
  },
  required: ['member_name', 'member_phone', 'elder_name', 'elder_language', 'elder_phone'],
  propertyOrdering: ['member_name', 'member_phone', 'elder_name', 'elder_language', 'elder_phone'],
};
const isAnswer = (v) => v && typeof v === 'object' && ['member_name', 'member_phone', 'elder_name', 'elder_phone'].every((k) => typeof v[k] === 'string');

const fail = (status, error) => ({ status, body: { error } });

export async function setupFill(body) {
  let transcript = typeof body?.text === 'string' ? body.text.trim() : '';
  let heardBy = null;
  if (!transcript) {
    if (typeof body?.audio !== 'string' || !body.audio) return fail(400, 'missing_audio');
    const heard = await transcribe({ audio: body.audio, mime: body.mime, lang: isLang(body?.lang) ? body.lang : 'en' });
    if (heard.status !== 200) return heard;
    transcript = String(heard.body.transcript || '').trim();
    heardBy = heard.body.model;
    if (!transcript) return fail(422, 'nothing_heard');
  }
  if (transcript.length > MAX_TEXT) return fail(413, 'text_too_long');
  transcript = withoutAssistantWords(transcript); // "Hey Saathi … Saathi over" is not a detail
  if (!transcript) return fail(422, 'nothing_heard');

  const rules = readByRules(transcript);
  const out = await generateJson({
    tag: 'setup-fill',
    system: PROMPTS.familySetup,
    parts: [{ text: `Languages (code: name): ${LANG_CODES.map((c) => `${c}: ${LANGS[c].name}`).join(', ')}\n\n<said>\n${transcript}\n</said>` }],
    schema: SCHEMA,
    validate: isAnswer,
    firstTimeoutMs: 9000,
    laterTimeoutMs: 5000,
  });

  let result;
  if (out.status === 200) result = { ...checkAnswer(out.body, transcript, rules), source: 'ai', model: out.body.model };
  else result = { fields: rules.fields, unsure: Object.keys(rules.fields).filter((k) => k !== 'phone' && k !== 'elderPhone'), source: 'rules', model: null };
  return { status: 200, body: { transcript, ...result, heardBy } };
}

// ---------------------------------------------------------------- the checks

/** Our rules over the AI's answer: keep what checks out, drop what can't be true, flag the rest. */
export function checkAnswer(v, transcript, rules = readByRules(transcript)) {
  const fields = {};
  const unsure = new Set();
  const said = saidDigits(transcript);

  // Phone numbers: valid Indian mobile, and actually said.
  for (const [key, from] of [['phone', v.member_phone], ['elderPhone', v.elder_phone]]) {
    const n = normalizePhone(from);
    if (n && said.includes(n)) fields[key] = n;
    else if (rules.fields[key]) (fields[key] = rules.fields[key]), unsure.add(key); // the AI's was wrong; ours, to check
  }
  if (fields.elderPhone && fields.elderPhone === fields.phone) {
    delete fields.elderPhone;
    unsure.add('elderPhone');
  }

  // Names: tidy; found in what was said, or marked for checking.
  for (const [key, from] of [['memberName', v.member_name], ['elderName', v.elder_name]]) {
    const name = tidyName(from);
    if (!name) {
      if (rules.fields[key]) (fields[key] = rules.fields[key]), unsure.add(key);
      continue;
    }
    fields[key] = name;
    if (!appears(name, transcript)) unsure.add(key);
  }

  // Language: one of ours; if the speaker named languages, one of those.
  const named = rules.languagesNamed;
  if (isLang(v.elder_language) && (!named.length || named.includes(v.elder_language))) {
    fields.elderLang = v.elder_language;
    if (!named.length) unsure.add('elderLang'); // worked out from a place or a guess
  } else if (rules.fields.elderLang) {
    fields.elderLang = rules.fields.elderLang;
    unsure.add('elderLang');
  }

  return { fields, unsure: FIELDS.filter((k) => unsure.has(k) && fields[k]) };
}

// ---------------------------------------------------------------- the rules alone

const DIGIT_WORDS = { zero: '0', oh: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9' };
const REPEAT = { double: 2, triple: 3 };
// Devanagari, Bengali, Gurmukhi, Gujarati, Odia, Tamil, Telugu, Kannada, Malayalam digits.
const DIGIT_BLOCKS = [0x0966, 0x09e6, 0x0a66, 0x0ae6, 0x0b66, 0x0be6, 0x0c66, 0x0ce6, 0x0d66, 0x06f0, 0x0660];

/** Indian-script digits to 0-9, and spoken digit words to digits ("double five" -> "5 5"). */
export function digitsAsNumbers(text) {
  let s = String(text || '').replace(/[٠-٩۰-۹०-९০-৯੦-੯૦-૯୦-୯௦-௯౦-౯೦-೯൦-൯]/g, (ch) => {
    const c = ch.codePointAt(0);
    const base = DIGIT_BLOCKS.find((b) => c >= b && c <= b + 9);
    return String(c - base);
  });
  const words = s.split(/(\s+)/);
  const out = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i].toLowerCase().replace(/[^a-z]/g, '');
    const times = REPEAT[w];
    const next = times && words[i + 2] ? words[i + 2].toLowerCase().replace(/[^a-z0-9]/g, '') : '';
    const nextDigit = DIGIT_WORDS[next] || (/^\d$/.test(next) ? next : '');
    if (times && nextDigit) {
      out.push(Array(times).fill(nextDigit).join(' '));
      i += 2;
    } else if (DIGIT_WORDS[w] && w === words[i].toLowerCase().replace(/[.,;]$/, '')) out.push(DIGIT_WORDS[w]);
    else out.push(words[i]);
  }
  return out.join('');
}

/** Every digit said, in order, with nothing between: "98765 43210" and "9 8 7 6 5…" both count. */
export const saidDigits = (text) => digitsAsNumbers(text).replace(/\D/g, '');

/** A 10-digit Indian mobile number (6-9 first), from "+91 98765-43210", "098765 43210"…; else ''. */
export function normalizePhone(s) {
  let d = digitsAsNumbers(s).replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : '';
}

const LANGUAGE_WORDS = {
  ...Object.fromEntries(LANG_CODES.flatMap((c) => [[LANGS[c].name.toLowerCase(), c], [LANGS[c].native.toLowerCase(), c]])),
  bangla: 'bn', oriya: 'or', odiya: 'or', tamizh: 'ta', telegu: 'te', malayali: 'ml', gujrati: 'gu', panjabi: 'pa', kanada: 'kn',
  हिंदी: 'hi', ತಮಿಳು: 'ta',
};
const KIN = ['amma', 'appa', 'amme', 'achan', 'ammi', 'abbu', 'abba', 'papa', 'mummy', 'mumma', 'mom', 'mommy', 'maa', 'baba', 'bapu', 'nani', 'nana', 'dadi', 'dada', 'paati', 'patti', 'thatha', 'thaatha', 'tatha', 'ajji', 'ajja', 'aai', 'aaji', 'aajoba', 'nanna', 'avva', 'ammamma', 'amamma', 'achamma', 'mother', 'father', 'grandma', 'grandpa'];
const STOP = new Set(['and', 'my', 'i', 'im', 'her', 'his', 'their', 'she', 'he', 'from', 'here', 'calling', 'speaking', 'the', 'is', 'number', 'mobile', 'phone', 'son', 'daughter', 'a', 'an', 'to', 'of', 'in', 'on', 'speaks', 'call', 'name']);

/** Read the form from the transcript with plain rules: the backup when the AI can't answer, and the check on it. */
export function readByRules(transcript) {
  const text = String(transcript || '');
  const fields = {};

  // Phone numbers, and whose each one is from the words just before it.
  const flat = digitsAsNumbers(text);
  const found = [];
  for (const m of flat.matchAll(/(?:\+?\s*91[\s-]*|0)?(?:\d[\s-]*){9}\d/g)) {
    const n = normalizePhone(m[0]);
    if (n && !found.some((f) => f.n === n)) found.push({ n, before: flat.slice(Math.max(0, m.index - 40), m.index).toLowerCase() });
  }
  // The nearer of "my …" and "her / his / Amma's …" before the number decides
  // ("my mother's number" -> the word after "my" is the parent's, so that's nearer).
  const elderWords = new RegExp(`\\b(her|his|their|parents?|${KIN.join('|')})\\b`, 'g');
  for (const f of found) {
    const myAt = f.before.lastIndexOf('my ');
    const elderAt = [...f.before.matchAll(elderWords)].pop()?.index ?? -1;
    f.whose = elderAt > myAt ? 'elder' : myAt !== -1 ? 'member' : '';
  }
  const member = found.find((f) => f.whose === 'member') || found.find((f) => !f.whose);
  const elder = found.find((f) => f.whose === 'elder' && f !== member) || found.find((f) => !f.whose && f !== member);
  if (member) fields.phone = member.n;
  if (elder) fields.elderPhone = elder.n;

  // The member's name: "my name is X", "I'm X", "this is X", "myself X".
  const lower = text.toLowerCase();
  const nameAt = lower.search(/\b(my name is|i am|i'm|im|this is|myself)\s+/);
  if (nameAt !== -1) {
    const rest = text.slice(nameAt).replace(/^(my name is|i am|i'm|im|this is|myself)\s+/i, '');
    const word = rest.split(/[\s,.;!?]+/)[0] || '';
    if (/^[\p{L}]{2,}$/u.test(word) && !STOP.has(word.toLowerCase()) && !KIN.includes(word.toLowerCase())) fields.memberName = tidyName(word);
  }

  // The parent: "I call her X" / "we call him X", else the first kinship word said.
  const callM = text.match(/\b(?:call|calls)\s+(?:her|him|them|my\s+\p{L}+)\s+([\p{L}]{2,})/iu);
  if (callM && !STOP.has(callM[1].toLowerCase())) fields.elderName = tidyName(callM[1]);
  else {
    const kin = lower.match(new RegExp(`\\b(${KIN.join('|')})\\b`));
    if (kin) fields.elderName = tidyName(kin[1]);
  }

  // Languages named. "Canada" counts as Kannada only next to "speak" or "language".
  const languagesNamed = [];
  const tokens = lower.split(/[^\p{L}\p{M}]+/u);
  tokens.forEach((tok, i) => {
    let c = LANGUAGE_WORDS[tok];
    if (!c && tok === 'canada' && /speak|language|bhasha/.test(tokens.slice(Math.max(0, i - 3), i + 3).join(' '))) c = 'kn';
    if (c && !languagesNamed.includes(c)) languagesNamed.push(c);
  });
  // The parent's language: the last Indian language named, else English if that's all.
  const pick = [...languagesNamed].reverse().find((c) => c !== 'en') || languagesNamed[0];
  if (pick) fields.elderLang = pick;

  return { fields, languagesNamed };
}

const esc = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+');
const ALT = (list) => [...list].sort((a, b) => b.length - a.length).map(esc).join('|');
const ASSISTANT_WORDS = new RegExp(
  `(^|[\\s,.!?;:।])(?:(?:hey|hi|ok|okay|hello)[\\s,]+)?(?:${ALT(ASSISTANT.wakeWords)})(?:[\\s,]+(?:${ALT(ASSISTANT.stopWords)}))?(?=$|[\\s,.!?;:।])[\\s,.!?;:।]*`,
  'giu',
);
/** Take out "Hey Saathi" and "Saathi over" (any of the 13 languages): they're commands, not details. */
export function withoutAssistantWords(text) {
  return String(text || '').replace(ASSISTANT_WORDS, '$1').replace(/\s+/g, ' ').replace(/^[\s,.!?]+|[\s,]+$/g, '').trim();
}

/** "  priya. " -> "Priya"; at most 40 characters; '' for nothing usable. */
export function tidyName(s) {
  const t = String(s || '').replace(/[^\p{L}\p{M}\s.'-]/gu, '').replace(/\s+/g, ' ').trim().replace(/[.'-]+$/, '');
  if (!t || t.length > 40) return '';
  return t.replace(/(^|\s)(\p{Ll})/gu, (m, sp, ch) => sp + ch.toUpperCase());
}

const appears = (name, text) => text.toLowerCase().includes(name.toLowerCase());
