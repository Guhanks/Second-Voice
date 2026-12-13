// Story time: short, true-to-life stories about the phone scams that are really
// happening in India (digital arrest, fake KYC, parcel drugs, electricity cut-off…),
// told the way a friend would tell what happened to someone they know. Each story
// lets the elder hear the caller's actual lines and the moment someone saw through
// them, so they recognise the trick if it ever comes to them. Played one after
// another like a radio programme, in the elder's own language.
// Stories are generated once by Gemini and cached per language, so the free
// quota is spent on new stories only, never on repeats.
import { isLang, LANGS, scriptShare } from '../src/lib/languages.js';
import { getDb, newId, now } from './db.js';
import { fail, generateJson } from './gemini.js';
import { synthesizeStory } from './tts.js';
import { hasGemini } from './keys.js';
import { hasGroq } from './groq.js';
import { PROMPTS, fill } from '../ai/prompts.js';
import { STORY_THEMES } from '../ai/scams.js';

const ENOUGH_CACHED = 8; // per language; after that a new one is made only sometimes
const NEW_STORY_CHANCE = 0.25;
// Stories cached before this kind existed (folk tales, one-voice stories) are no longer served.
const KIND = 'scam_story_2';
// Each paragraph is voiced by /api/tts in one request (its limit is 600 characters).
const MAX_PARAGRAPH = 560;

export const THEMES = STORY_THEMES;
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

// The prompt is ai/prompts/story.md; the storyteller is ai/prompts/story-writer.md.
const PROMPT = (lang, theme, avoid) =>
  fill(PROMPTS.story, {
    scam: theme.seed,
    language: LANGS[lang].name,
    avoid: avoid.length ? `- Use different people and names from these stories, already told: ${avoid.join('; ')}.` : '',
  });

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
// A story for Kannada listeners must be in Kannada: mostly Kannada letters, with
// room for the English words people mix in. (The model has answered in English.)
const MIN_SCRIPT_SHARE = 0.6;
const storyText = (v) =>
  [v.title, ...(v.paragraphs || []).map((p) => (typeof p === 'string' ? p : (p?.lines || []).map((l) => l?.text).join(' '))), v.tip].join(' ');
export const inLanguage = (v, lang) => scriptShare(stripCues(storyText(v)), lang) >= MIN_SCRIPT_SHARE;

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

/** The stories kept for this language (right kind, right language), oldest first. */
function cachedStories(lang) {
  return getDb()
    .prepare('SELECT * FROM stories WHERE lang = ? ORDER BY created_at')
    .all(lang)
    .filter((row) => {
      const v = parse(row);
      return v.kind === KIND && inLanguage({ title: row.title, ...v }, lang); // never serve one in the wrong language
    });
}

const writing = new Map(); // lang -> Promise: one new story per language at a time

/** Write (and start voicing) one new story. Resolves with the saved row, or the AI's failure. */
function writeStory(lang) {
  if (writing.has(lang)) return writing.get(lang);
  const job = (async () => {
    const db = getDb();
    const cached = cachedStories(lang);
    const theme = pickTheme(cached.map((row) => parse(row).scam_type));
    const out = await generateJson({
      tag: 'story',
      system: PROMPTS.storyWriter,
      parts: [{ text: PROMPT(lang, theme, cached.map((s) => s.title).slice(-20)) }],
      schema: SCHEMA,
      validate: (v) => isStory(v) && inLanguage(v, lang), // wrong language: the next model tries
      firstTimeoutMs: 20000,
      laterTimeoutMs: 15000,
      hedgeMs: 0, // not urgent: never spend a second request on a story
    });
    if (out.status !== 200) return { out };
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
    return { row: db.prepare('SELECT * FROM stories WHERE id = ?').get(id) };
  })().finally(() => writing.delete(lang));
  writing.set(lang, job);
  return job;
}

/**
 * The next story for this language. A kept one is served at once; new ones are
 * written in the background (so the next story is ready while this one plays).
 * Only when nothing is kept yet (a fresh server) does the listener wait for one.
 */
export async function nextStory({ lang, after }) {
  if (!isLang(lang)) lang = 'en';
  const canWrite = hasGemini() || hasGroq();
  const cached = cachedStories(lang);
  const pool = cached.filter((s) => s.id !== after);
  const wantNew = cached.length < ENOUGH_CACHED || Math.random() < NEW_STORY_CHANCE;

  if (pool.length) {
    if (wantNew && canWrite) writeStory(lang).catch(() => {}); // for next time, not for now
    return { status: 200, body: toStory(pool[Math.floor(Math.random() * pool.length)]) };
  }
  if (!canWrite) return fail(503, 'not_configured');
  const { row, out } = await writeStory(lang);
  if (!row) return out;
  writeStory(lang).catch(() => {}); // and the next one, while this one plays
  return { status: 200, body: toStory(row) };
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
