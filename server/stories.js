// Story time: short, true-to-life stories about the phone scams that are really
// happening in India (digital arrest, fake KYC, parcel drugs, electricity cut-off…),
// told the way a friend would tell what happened to someone they know. Each story
// lets the elder hear the caller's actual lines and the moment someone saw through
// them, so they recognise the trick if it ever comes to them. Played one after
// another like a radio programme, in the elder's own language.
// Stories are generated once by Gemini and cached per language, so the free
// quota is spent on new stories only, never on repeats.
import { isLang, LANGS } from '../src/lib/languages.js';
import { getDb, newId, now } from './db.js';
import { fail, generateJson } from './gemini.js';
import { synthesizeStory } from './tts.js';

const ENOUGH_CACHED = 8; // per language; after that a new one is made only sometimes
const NEW_STORY_CHANCE = 0.25;
// Stories cached before this kind existed (folk tales, one-voice stories) are no longer served.
const KIND = 'scam_story_2';
// Each paragraph is voiced by /api/tts in one request (its limit is 600 characters).
const MAX_PARAGRAPH = 560;

// The scams the stories rotate through, least-told first, so over a week of
// listening the elder hears every common trick once.
export const THEMES = [
  {
    id: 'digital_arrest',
    seed: 'A caller says he is from the police or CBI, that a case is registered in her name, keeps her on a video call for hours, says she is under "digital arrest", must not tell anyone, and must move her savings to a "verification account".',
  },
  {
    id: 'parcel_drugs',
    seed: 'A courier company calls about a parcel in his name with drugs or fake passports inside, then "transfers" the call to a police officer who demands money to settle it.',
  },
  {
    id: 'fake_kyc',
    seed: 'A "bank" caller says the KYC is pending and the account will be blocked today, and asks for the OTP that just came on the phone to "update" it.',
  },
  {
    id: 'electricity_disconnection',
    seed: 'A message and then a call say the electricity will be cut tonight because the last bill was not updated, and to call an "officer" who asks to install an app or pay a small amount by UPI.',
  },
  {
    id: 'relative_in_trouble',
    seed: 'A crying voice says it is the grandson, he has had an accident or been arrested, needs money right now, and please do not tell his parents.',
  },
  {
    id: 'remote_access_app',
    seed: 'A helpful caller offers to fix a problem with the pension or bank app and asks him to install AnyDesk or a "support" app and read out the number on the screen.',
  },
  {
    id: 'lottery_prize',
    seed: 'A cheerful caller says she has won a car or a big prize in a lucky draw, and only needs to pay a small tax or processing fee first.',
  },
  {
    id: 'refund_cashback',
    seed: 'A caller offers a refund or cashback and sends a UPI "collect" request, saying to enter the PIN to receive the money, when the PIN actually sends money.',
  },
  {
    id: 'investment_or_job',
    seed: 'A friendly person on WhatsApp shares a scheme that doubles money, shows small early profits to build trust, then asks for a big deposit.',
  },
  {
    id: 'fake_authority',
    seed: 'A caller claiming to be from TRAI or the telecom company says the SIM will be blocked in two hours because the Aadhaar was misused, and connects to a "senior officer".',
  },
];
const THEME_IDS = THEMES.map((t) => t.id);

// Each paragraph is a list of spoken lines: the storyteller's, and the scam caller's
// own words (voiced by a second, different voice, like a radio play).
const SCHEMA = {
  type: 'OBJECT',
  properties: {
    title: { type: 'STRING' },
    paragraphs: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          lines: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: { who: { type: 'STRING', enum: ['narrator', 'caller'] }, text: { type: 'STRING' } },
              required: ['who', 'text'],
              propertyOrdering: ['who', 'text'],
            },
          },
        },
        required: ['lines'],
      },
    },
    tip: { type: 'STRING' },
  },
  required: ['title', 'paragraphs', 'tip'],
  propertyOrdering: ['title', 'paragraphs', 'tip'],
};

const SYSTEM =
  'You tell elderly people in India true-to-life stories about phone scams, so they recognise the tricks before they happen to them. ' +
  'You sound like a warm, sensible friend telling what happened to someone they know: never a teacher, never a news announcer, never a children\'s storyteller. ' +
  'Everything you write is read aloud by a voice, so it must sound natural when spoken.';

const PROMPT = (lang, theme, avoid) => `Write one short story about this phone scam, for an elderly listener in India.

<scam>
${theme.seed}
</scam>

Who it is about: an ordinary person in their sixties or seventies, with a name, a town and a home life that feel familiar to ${LANGS[lang].name} speakers. Someone like the listener, never the listener themself.

How to tell it:
- Language: ${LANGS[lang].name}, in its own script. Everyday spoken words, the way people of that age really talk at home, including the English words they normally use (OTP, bank, KYC, parcel, police, account). Respectful and warm, for adults.
- Not a fable or a children's story: no "once upon a time", no animals, no moral spelled out like a schoolbook.
- Tell it like you are telling a friend what happened to someone you know. Small, real details of the day (the tea going cold, the pension day, the grandson's photo on the wall). What the person felt: confused, frightened, ashamed to ask, unsure.
- Two or three times, let the caller speak for himself: exactly the kind of words scammers really use, so the listener will recognise them if they ever hear them. These are separate lines (see below), voiced by a different actor.
- The turning point: the small thing that felt wrong, and what the person did (put the phone down, called their son or daughter, rang the bank on the number in the passbook, or called 1930, the cyber crime helpline). Usually they are saved. Sometimes, honestly, they lost some money, reported it quickly on 1930 and got help. Never shame, blame or make fun of them.
- It is a word-for-word script for a voice actor, so write the way people really talk, not the way they write: sentences of different lengths, mostly short; little hesitations and asides ("and then... well", "you know how it is"); "..." where the teller trails off. No lists, headings, brackets, abbreviations or digits, except the helpline 1930. Never write stage directions like "she said sadly".
- Where it helps, add a few of these cues (always in English, in angle brackets, never more than one in a sentence): <short pause>, <long pause>, <breath>, <sigh>, <gasp>, <chuckle>. For example: "She picked up the phone. <short pause> It was not her son."
- paragraphs: 5 or 6, about 250 words in total. Each is a list of lines in order:
  - who "narrator": the storyteller (everything except the caller's own words; the elder's words are told by the storyteller, in quotes).
  - who "caller": only the scam caller's own spoken words, with no quotation marks and no "he said".
  Every paragraph, read without the cues, must be under 450 characters.
- title: short and plain, like the name of a radio story, for example "Kamala's parcel call".
- tip: one or two sentences in the same language, said like a friend would say it: the one sign to remember from this story, and what to do.
${avoid.length ? `- Use different people and names from these stories, already told: ${avoid.join('; ')}.` : ''}`;

const parse = (row) => {
  try {
    return JSON.parse(row.body);
  } catch {
    return {};
  }
};
// What the elder reads on screen, and what the one-voice backup speaks: the cues
// removed, the caller's words in quotes.
export const stripCues = (text) => String(text).replace(/<[^<>\n]{1,30}>/g, ' ').replace(/\s+/g, ' ').trim();
export const paragraphText = (lines) =>
  lines
    .map((l) => (l.who === 'caller' ? `"${stripCues(l.text)}"` : stripCues(l.text)))
    .filter((t) => t && t !== '""')
    .join(' ');

// The client gets the paragraphs as text; the lines stay on the server, for the audio.
// `audio`: the whole story can be fetched as one recording (older stories can't).
const toStory = (row) => {
  const { lines, ...v } = parse(row);
  return { id: row.id, lang: row.lang, title: row.title, ...v, audio: Boolean(lines) };
};

/** The scam told least often so far in this language (ties broken at random). */
export function pickTheme(toldTypes, rnd = Math.random) {
  const counts = new Map(THEME_IDS.map((id) => [id, 0]));
  for (const t of toldTypes) if (counts.has(t)) counts.set(t, counts.get(t) + 1);
  const least = Math.min(...counts.values());
  const pool = THEMES.filter((t) => counts.get(t.id) === least);
  return pool[Math.floor(rnd() * pool.length)];
}

const isLine = (l) => ['narrator', 'caller'].includes(l?.who) && typeof l.text === 'string' && l.text.length <= 600;
export const isStory = (v) =>
  typeof v?.title === 'string' &&
  v.title.trim().length > 0 &&
  Array.isArray(v.paragraphs) &&
  v.paragraphs.length >= 3 &&
  v.paragraphs.length <= 8 &&
  v.paragraphs.every((p) => {
    if (!Array.isArray(p?.lines) || !p.lines.length || p.lines.length > 12 || !p.lines.every(isLine)) return false;
    const text = paragraphText(p.lines);
    return text.length > 0 && text.length <= MAX_PARAGRAPH;
  }) &&
  typeof v.tip === 'string' &&
  stripCues(v.tip).length > 0 &&
  stripCues(v.tip).length <= MAX_PARAGRAPH;

/** The next story for this language: a cached one, or a new one now and then. */
export async function nextStory({ lang, after }) {
  if (!isLang(lang)) lang = 'en';
  const db = getDb();
  const cached = db
    .prepare('SELECT * FROM stories WHERE lang = ? ORDER BY created_at')
    .all(lang)
    .filter((row) => parse(row).kind === KIND);
  const pool = cached.filter((s) => s.id !== after);
  const wantNew = cached.length < ENOUGH_CACHED || Math.random() < NEW_STORY_CHANCE;

  if (wantNew && process.env.GEMINI_API_KEY) {
    const theme = pickTheme(cached.map((row) => parse(row).scam_type));
    const out = await generateJson({
      tag: 'story',
      system: SYSTEM,
      parts: [{ text: PROMPT(lang, theme, cached.map((s) => s.title).slice(-20)) }],
      schema: SCHEMA,
      validate: isStory,
      firstTimeoutMs: 20000,
      laterTimeoutMs: 15000,
      hedgeMs: 0, // not urgent: never spend a second request on a story
    });
    if (out.status === 200) {
      const v = out.body;
      const lines = v.paragraphs.map((p) => p.lines.map((l) => ({ who: l.who, text: String(l.text).trim() })).filter((l) => l.text));
      const tip = String(v.tip).trim();
      const id = newId('st');
      db.prepare('INSERT INTO stories (id, lang, title, body, created_at) VALUES (?, ?, ?, ?, ?)').run(
        id,
        lang,
        stripCues(v.title).slice(0, 120),
        JSON.stringify({
          kind: KIND,
          scam_type: theme.id,
          paragraphs: lines.map(paragraphText),
          tip: stripCues(tip),
          lines: { paragraphs: lines, tip },
        }),
        now(),
      );
      storyAudio({ id }).catch(() => {}); // start voicing it now: the phone asks for it next
      return { status: 200, body: toStory(db.prepare('SELECT * FROM stories WHERE id = ?').get(id)) };
    }
    if (!pool.length) return out; // nothing cached to fall back on
  }
  if (!pool.length) return fail(503, process.env.GEMINI_API_KEY ? 'no_story' : 'not_configured');
  return { status: 200, body: toStory(pool[Math.floor(Math.random() * pool.length)]) };
}

// ---- The story's audio: voiced once, kept, served to every later listener ----

const voicing = new Map(); // story id -> Promise: one request to Gemini per story, however many ask

/** Lines for the voice: the paragraphs with a pause between them, then the tip. */
export const storyLines = (lines) => [
  ...lines.paragraphs.flatMap((p, i) => (i ? [{ who: 'narrator', text: '<long pause>' }, ...p] : p)),
  { who: 'narrator', text: `<long pause> ${lines.tip}` },
];

/** GET /api/stories/audio?id=  ->  the whole story and its tip as one WAV. */
export async function storyAudio({ id }) {
  if (typeof id !== 'string' || !/^st_[\w-]{6,20}$/.test(id)) return fail(400, 'bad_id');
  const db = getDb();
  const saved = db.prepare('SELECT audio, type FROM story_audio WHERE id = ?').get(id);
  if (saved) return { status: 200, audio: Buffer.from(saved.audio), type: saved.type };
  const row = db.prepare('SELECT * FROM stories WHERE id = ?').get(id);
  const v = row && parse(row);
  if (!v?.lines) return fail(404, 'no_audio'); // an older story: the phone voices it paragraph by paragraph
  if (!voicing.has(id)) {
    const job = synthesizeStory(storyLines(v.lines))
      .then((out) => {
        if (out.status === 200)
          db.prepare('INSERT OR REPLACE INTO story_audio (id, audio, type, created_at) VALUES (?, ?, ?, ?)').run(id, out.audio, out.type, now());
        return out;
      })
      .finally(() => voicing.delete(id));
    voicing.set(id, job);
  }
  return voicing.get(id);
}
