// Story time: short, gentle retellings of well-known Indian folk tales
// (Panchatantra, Jataka, Hitopadesha, Tenali Raman, Akbar–Birbal…) in the
// elder's own language, played one after another like a radio programme.
// Each ends with a one-line safety tip, so listening doubles as scam awareness.
// Stories are generated once by Gemini and cached per language, so the free
// quota is spent on new stories only, never on repeats.
import { isLang, LANGS } from '../src/lib/languages.js';
import { getDb, newId, now } from './db.js';
import { fail, generateJson } from './gemini.js';

const ENOUGH_CACHED = 8; // per language; after that a new one is made only sometimes
const NEW_STORY_CHANCE = 0.25;

const TALE_SOURCES = [
  'the Panchatantra',
  'the Jataka tales',
  'the Hitopadesha',
  'the stories of Tenali Raman',
  'the stories of Akbar and Birbal',
  'the stories of Mulla Nasruddin',
  'Indian village folk tales',
];

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    title: { type: 'STRING' },
    paragraphs: { type: 'ARRAY', items: { type: 'STRING' } },
    tip: { type: 'STRING' },
  },
  required: ['title', 'paragraphs', 'tip'],
  propertyOrdering: ['title', 'paragraphs', 'tip'],
};

const PROMPT = (lang, source, avoid) => `Retell one well-known, traditional story from ${source} for an elderly listener in India, to be read aloud slowly like a radio story.

- Language: ${LANGS[lang].name}, in its own script, simple everyday words, the respectful register. Keep it warm and gentle; nothing frightening, violent, political or religiously divisive.
- title: the story's short title.
- paragraphs: 4 to 6 short paragraphs, about 220 words in total. Spoken style: short sentences that are easy to follow by ear. End with the story's gentle lesson.
- tip: one short, friendly sentence in the same language reminding them of a phone-safety habit, for example that police and banks never ask for money or an OTP on the phone, or to call family before paying anyone. Vary it.
${avoid.length ? `- Choose a different story from these, already told: ${avoid.join('; ')}.` : ''}`;

const toStory = (row) => ({ id: row.id, lang: row.lang, title: row.title, ...JSON.parse(row.body) });

/** The next story for this language: a cached one, or a new one now and then. */
export async function nextStory({ lang, after }) {
  if (!isLang(lang)) lang = 'en';
  const db = getDb();
  const cached = db.prepare('SELECT * FROM stories WHERE lang = ?').all(lang);
  const pool = cached.filter((s) => s.id !== after);
  const wantNew = cached.length < ENOUGH_CACHED || Math.random() < NEW_STORY_CHANCE;

  if (wantNew && process.env.GEMINI_API_KEY) {
    const source = TALE_SOURCES[Math.floor(Math.random() * TALE_SOURCES.length)];
    const out = await generateJson({
      tag: 'story',
      system: 'You are a gentle storyteller for elderly people in India.',
      parts: [{ text: PROMPT(lang, source, cached.map((s) => s.title).slice(-20)) }],
      schema: SCHEMA,
      validate: (v) => typeof v.title === 'string' && Array.isArray(v.paragraphs) && v.paragraphs.length >= 2,
      firstTimeoutMs: 20000,
      laterTimeoutMs: 15000,
      hedgeMs: 0, // not urgent: never spend a second request on a story
    });
    if (out.status === 200) {
      const v = out.body;
      const paragraphs = v.paragraphs.map((p) => String(p).trim()).filter(Boolean).slice(0, 8);
      const id = newId('st');
      db.prepare('INSERT INTO stories (id, lang, title, body, created_at) VALUES (?, ?, ?, ?, ?)').run(
        id,
        lang,
        String(v.title).slice(0, 120),
        JSON.stringify({ paragraphs, tip: String(v.tip || '').slice(0, 300) }),
        now(),
      );
      return { status: 200, body: toStory(db.prepare('SELECT * FROM stories WHERE id = ?').get(id)) };
    }
    if (!pool.length) return out; // nothing cached to fall back on
  }
  if (!pool.length) return fail(503, process.env.GEMINI_API_KEY ? 'no_story' : 'not_configured');
  return { status: 200, body: toStory(pool[Math.floor(Math.random() * pool.length)]) };
}
