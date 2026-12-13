// Keeps the database across restarts on hosts with a wiped disk (Render's free
// plan erases files on every deploy and every sleep). A compressed copy of the
// tables that matter goes to an Upstash Redis store (free tier, plain HTTPS, no
// dependency) whenever something changed; on start, an empty database is filled
// back from it.
//
// Needs UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN. Without them nothing
// changes (local runs keep their file anyway).
//
// Kept: families, members, paired phones, alerts and replies, check-ins, the family
// voice, partner data, push keys, the phone-line setting, and stories (text). Not
// kept: story and speech recordings (made again when needed) and short-lived codes.

import { gzipSync, gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { getDb } from './db.js';

// Parents before children (foreign keys).
export const TABLES = [
  'orgs', 'org_admins', 'org_codes',
  'households', 'members', 'devices', 'push_subs',
  'alerts', 'replies', 'checkins', 'phone_line', 'events', 'kv',
  'scam_numbers', 'scam_number_reports', 'org_warnings',
  'stories', 'voices',
];
const OPTIONAL = ['voices', 'stories']; // dropped (in this order) if the copy gets too big
const KEY = 'sv:snapshot';
const MAX_BYTES = 900 * 1024; // under Upstash's 1 MB request limit
const EVERY_MS = 20000;

const url = () => (process.env.UPSTASH_REDIS_REST_URL || '').replace(/\/+$/, '');
const token = () => process.env.UPSTASH_REDIS_REST_TOKEN || '';
export const backupConfigured = () => /^(https:\/\/|http:\/\/localhost[:/])/.test(url()) && token().length > 10;

async function redis(cmd) {
  const res = await fetch(url(), {
    method: 'POST',
    headers: { authorization: `Bearer ${token()}`, 'content-type': 'application/json' },
    body: JSON.stringify(cmd),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`backup store ${res.status}`);
  return (await res.json()).result;
}

// Binary columns (the family voice) survive JSON as base64.
const enc = (v) => (v instanceof Uint8Array ? { $b64: Buffer.from(v).toString('base64') } : v);
const dec = (v) => (v && typeof v === 'object' && typeof v.$b64 === 'string' ? Buffer.from(v.$b64, 'base64') : v);

/** The tables as one compressed, base64 string (or null if even the core is too big). */
export function exportSnapshot(db = getDb()) {
  const tables = {};
  for (const t of TABLES) tables[t] = db.prepare(`SELECT * FROM ${t}`).all().map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, enc(v)])));
  const pack = () => gzipSync(Buffer.from(JSON.stringify({ v: 1, tables }))).toString('base64');
  let out = pack();
  for (const t of OPTIONAL) {
    if (out.length <= MAX_BYTES) break;
    tables[t] = [];
    out = pack();
  }
  return out.length <= MAX_BYTES ? out : null;
}

/** Fill the database from a snapshot string. Returns the number of rows restored. */
export function importSnapshot(snapshot, db = getDb()) {
  const { tables } = JSON.parse(gunzipSync(Buffer.from(snapshot, 'base64')).toString('utf8'));
  let n = 0;
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec('BEGIN');
  try {
    for (const t of TABLES) {
      const cols = new Set(db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name));
      for (const row of tables[t] || []) {
        const keys = Object.keys(row).filter((k) => cols.has(k)); // a column dropped since: skipped
        if (!keys.length) continue;
        db.prepare(`INSERT OR REPLACE INTO ${t} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).run(...keys.map((k) => dec(row[k])));
        n++;
      }
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
  return n;
}

const isEmpty = (db) => !db.prepare('SELECT 1 FROM households LIMIT 1').get();

/** On start: a fresh (wiped) database is filled back from the last copy. */
export async function restoreBackup() {
  if (!backupConfigured()) return { restored: 0, reason: 'not_configured' };
  const db = getDb();
  if (!isEmpty(db)) return { restored: 0, reason: 'not_empty' };
  try {
    const snap = await redis(['GET', KEY]);
    if (!snap) return { restored: 0, reason: 'no_backup' };
    const restored = importSnapshot(snap, db);
    console.log(`backup: restored ${restored} rows`);
    return { restored };
  } catch (e) {
    console.warn('backup: restore failed', e.message);
    return { restored: 0, reason: 'failed' };
  }
}

let lastHash = '';
let timer = null;
/** Save a copy if anything changed since the last one. */
export async function saveBackup() {
  if (!backupConfigured()) return false;
  const snap = exportSnapshot();
  if (!snap) return console.warn('backup: too big to keep'), false;
  const hash = createHash('sha256').update(snap).digest('hex');
  if (hash === lastHash) return false;
  await redis(['SET', KEY, snap]);
  lastHash = hash;
  return true;
}

/** Every 20 s (only when something changed), and once more when the host stops the server. */
export function startBackups() {
  if (!backupConfigured() || timer) return;
  const save = () => saveBackup().catch((e) => console.warn('backup: save failed', e.message));
  timer = setInterval(save, EVERY_MS);
  timer.unref?.();
  for (const sig of ['SIGTERM', 'SIGINT']) {
    process.once(sig, () => {
      save().finally(() => process.exit(0));
      setTimeout(() => process.exit(0), 8000).unref?.(); // never hang the shutdown
    });
  }
}
