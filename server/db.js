// SQLite storage (built into Node: node:sqlite, no database server to run).
// What is stored, and for how long, is listed in PRIVACY.md. In short:
//  - tokens are stored only as SHA-256 hashes
//  - an alert's words are stored only after the elder said "yes" to telling family
//  - alerts, replies and events are deleted after RETENTION_DAYS
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';

export const RETENTION_DAYS = 30;

let db = null;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS households (
  id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  elder_name TEXT NOT NULL,
  elder_lang TEXT NOT NULL,
  voice_mode TEXT NOT NULL DEFAULT 'auto',
  checkin_by TEXT NOT NULL DEFAULT '11:00',   -- IST; no check-in by then -> family is told ('' = off)
  missed_notified_on TEXT NOT NULL DEFAULT '' -- IST date we last sent a "missed check-in" notice
);
CREATE TABLE IF NOT EXISTS checkins (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  mood TEXT NOT NULL CHECK (mood IN ('well', 'okay', 'unwell', 'unclear')),
  needs_help INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  language TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS checkins_by_household ON checkins (household_id, created_at DESC);
CREATE TABLE IF NOT EXISTS members (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  relation TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  token_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS push_subs (
  endpoint TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  sub_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS codes (
  code TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('pair', 'invite')),
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS alerts (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  device_id TEXT,
  created_at INTEGER NOT NULL,
  risk TEXT NOT NULL,
  scam_type TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  transcript TEXT NOT NULL DEFAULT '',
  language TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'seen', 'resolved')),
  seen_at INTEGER
);
CREATE INDEX IF NOT EXISTS alerts_by_household ON alerts (household_id, created_at DESC);
-- The real phone line (phoneLine.js): which family's elder a Twilio call rings. One per server.
CREATE TABLE IF NOT EXISTS phone_line (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  elder_phone TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS replies (
  id TEXT PRIMARY KEY,
  alert_id TEXT REFERENCES alerts(id) ON DELETE CASCADE,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS voices (
  household_id TEXT PRIMARY KEY REFERENCES households(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL,
  mime TEXT NOT NULL,
  data BLOB NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  household_id TEXT,
  type TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  risk TEXT, language TEXT, source TEXT, latency_ms INTEGER
);
CREATE INDEX IF NOT EXISTS events_by_time ON events (created_at);
CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS stories (
  id TEXT PRIMARY KEY,
  lang TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,          -- JSON: { kind, scam_type, paragraphs: [], tip, lines: { paragraphs: [[{who, text}]], tip } }
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS stories_by_lang ON stories (lang);
-- Fixed app phrases and story text, voiced once and replayed (never personal text).
CREATE TABLE IF NOT EXISTS tts_cache (
  k TEXT PRIMARY KEY,          -- sha256 of voice settings + style + language + text
  audio BLOB NOT NULL,
  type TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
-- Each story voiced once (a WAV of a few MB), then replayed from here.
CREATE TABLE IF NOT EXISTS story_audio (
  id TEXT PRIMARY KEY,         -- the story's id
  audio BLOB NOT NULL,
  type TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
-- Partners (banks, insurers, care homes, NGOs, resident associations) enroll many
-- elders. They see totals and trends; never what was said on a call.
CREATE TABLE IF NOT EXISTS orgs (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('bank', 'insurer', 'care', 'ngo', 'rwa')),
  plan TEXT NOT NULL DEFAULT 'pilot',
  demo INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS org_admins (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS org_codes (
  code TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
-- Scam Number Network: a number one family reports is flagged for every family
-- and partner. Stored as a keyed hash plus a masked form (+91 98XXX XX123):
-- the full number is never kept. One report per household per number.
CREATE TABLE IF NOT EXISTS scam_numbers (
  hash TEXT PRIMARY KEY,
  masked TEXT NOT NULL,
  scam_type TEXT,
  first_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL
);
-- A partner's spoken warning to its enrolled elders ("many digital arrest calls
-- this week"). Only the scam type is stored; the words are fixed text on the phone.
CREATE TABLE IF NOT EXISTS org_warnings (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  scam_type TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS scam_number_reports (
  hash TEXT NOT NULL REFERENCES scam_numbers(hash) ON DELETE CASCADE,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  scam_type TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (hash, household_id)
);
`;

// Columns added after the first release: added in place on older databases.
const ADDED_COLUMNS = [
  ['households', 'elder_phone', "TEXT NOT NULL DEFAULT ''"],
  ['households', 'text_scale', 'REAL NOT NULL DEFAULT 1'], // elder's text size, set by the family
  ['households', 'org_id', 'TEXT'], // the partner that enrolled this household, if any
  ['households', 'org_share', 'INTEGER NOT NULL DEFAULT 0'], // family agreed the partner may see safety status
  ['events', 'scam_type', 'TEXT'], // for partner trends: the kind of scam, never the words
  ['alerts', 'source', 'TEXT'], // 'guard' when Call Guard heard it live during the call
  ['households', 'guard_speaks', 'INTEGER NOT NULL DEFAULT 1'], // Call Guard may speak to a scam caller
  ['alerts', 'urgent', 'INTEGER NOT NULL DEFAULT 0'], // money at risk: a code, PIN or app had already gone to the caller
];

function migrate(d) {
  for (const [table, column, def] of ADDED_COLUMNS) {
    const cols = d.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (!cols.includes(column)) d.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${def}`);
  }
  d.exec('CREATE INDEX IF NOT EXISTS households_by_org ON households (org_id)');
}

/** Open (once) the database. `file` ':memory:' is used by the tests. */
export function getDb(file = process.env.SV_DB || path.join(process.env.DATA_DIR || 'data', 'second-voice.db')) {
  if (db) return db;
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
  db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  migrate(db);
  return db;
}

/** Tests: start again with a fresh in-memory database. */
export function resetDbForTests() {
  db?.close();
  db = null;
  return getDb(':memory:');
}

export const now = () => Date.now();
export const newId = (prefix) => `${prefix}_${randomBytes(9).toString('base64url')}`;
export const newToken = () => randomBytes(32).toString('base64url');
export const hashToken = (t) => createHash('sha256').update(String(t)).digest('hex');

// Codes people may type or read aloud: no 0/O/1/I/L.
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export function newCode(len = 6) {
  const bytes = randomBytes(len);
  return [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

export function kvGet(k) {
  return getDb().prepare('SELECT v FROM kv WHERE k = ?').get(k)?.v ?? null;
}
export function kvSet(k, v) {
  getDb().prepare('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').run(k, v);
}

/**
 * Delete households and everything of theirs: members (and their push
 * addresses), phones, codes, alerts, replies, check-ins, the voice message,
 * number reports and the anonymous check events.
 */
export function dropHouseholds(ids) {
  if (!ids.length) return 0;
  const d = getDb();
  const events = d.prepare('DELETE FROM events WHERE household_id = ?');
  const household = d.prepare('DELETE FROM households WHERE id = ?'); // the rest cascades
  d.exec('BEGIN');
  try {
    for (const id of ids) {
      events.run(id);
      household.run(id);
    }
    // A number nobody reports any more is forgotten.
    d.prepare('DELETE FROM scam_numbers WHERE hash NOT IN (SELECT hash FROM scam_number_reports)').run();
    d.exec('COMMIT');
  } catch (err) {
    d.exec('ROLLBACK');
    throw err;
  }
  return ids.length;
}

/** Delete everything older than the retention window, and expired codes. */
export function purgeOld() {
  const d = getDb();
  const cutoff = now() - RETENTION_DAYS * 86400000;
  // Demo copies (one per visitor: demo families, demo partners and their made-up
  // households) go after the same window, with everything in them.
  const demos = d
    .prepare(
      `SELECT id FROM households
        WHERE (created_at < :cutoff AND id IN (SELECT household_id FROM members WHERE relation = 'demo'))
           OR org_id IN (SELECT id FROM orgs WHERE demo = 1 AND id != 'org_demo_network' AND created_at < :cutoff)`,
    )
    .all({ cutoff })
    .map((r) => r.id);
  dropHouseholds(demos);
  d.prepare("DELETE FROM orgs WHERE demo = 1 AND id != 'org_demo_network' AND created_at < ?").run(cutoff);
  d.prepare('DELETE FROM alerts WHERE created_at < ?').run(cutoff);
  d.prepare('DELETE FROM replies WHERE created_at < ?').run(cutoff);
  d.prepare('DELETE FROM checkins WHERE created_at < ?').run(cutoff);
  d.prepare('DELETE FROM events WHERE created_at < ?').run(cutoff);
  d.prepare('DELETE FROM org_warnings WHERE created_at < ?').run(cutoff);
  d.prepare('DELETE FROM codes WHERE expires_at < ?').run(now());
  d.prepare('DELETE FROM org_codes WHERE expires_at < ?').run(now());
  // Scam numbers are recycled and re-bought: forget one nobody has reported for 180 days.
  d.prepare('DELETE FROM scam_numbers WHERE last_at < ?').run(now() - 180 * 86400000);
}
