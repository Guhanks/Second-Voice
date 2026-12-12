// Scam Number Network. When a family reports the number that called their parent,
// every family and every partner sees that number flagged ("reported by 4
// families"). The more families join, the faster a new scam number is known:
// the network effect is the moat.
//
// Privacy: the full number is never stored. We keep an HMAC of it (keyed with a
// per-server secret, so the table can't be reversed by hashing every 10-digit
// number) and a masked form for display (+91 98XXX XX123). Reports count
// distinct households; one family can't inflate a number by reporting twice.
import { createHmac, randomBytes } from 'node:crypto';
import { getDb, kvGet, kvSet, now } from './db.js';
import { HttpError, publishToOrg } from './households.js';
import { SCAM_TYPES } from './prompt.js';
import { NUMBER_CONFIRMED_AT } from '../ai/guardrails.js';

let secret = null;
function key() {
  if (secret) return secret;
  secret = process.env.NUMBER_SECRET || kvGet('number_secret');
  if (!secret) {
    secret = randomBytes(32).toString('base64url');
    kvSet('number_secret', secret);
  }
  return secret;
}

/**
 * Normalise what a person typed into one canonical number, or null.
 * Indian numbers become 10 digits ("+91 98765-43210", "098765 43210" → "9876543210");
 * others keep their digits (6 to 15). Landlines with STD codes keep the code.
 */
export function normaliseNumber(input) {
  let d = String(input || '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2); // 0091 98123 45678 (international prefix)
  if (d.length === 13 && d.startsWith('910')) d = d.slice(3); // +91 (0) 98123 45678
  else if (d.length >= 11 && d.startsWith('0') && isTollFree(d.slice(1))) d = d.slice(1); // 01800 425 3800
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 13 && d.startsWith('091')) d = d.slice(3);
  else if (d.length === 13 && d.startsWith('91') && isTollFree(d.slice(2))) d = d.slice(2); // +91 1800 123 4567
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length < 6 || d.length > 15) return null;
  if (/^(\d)\1+$/.test(d)) return null; // 0000000000 and friends
  return d;
}

/**
 * Indian toll-free (1800) and shared-cost (1860) numbers: banks', insurers' and
 * helplines' official lines, registered to the company. They can't be flagged, so a
 * grudge or a scammer can't poison a real bank's helpline. (Mobiles start with 6-9,
 * and no landline's local number starts with 0, so nothing else matches.)
 */
export const isTollFree = (n) => /^18(00|60)\d{4,7}$/.test(n);

/** A number counts as confirmed once this many families reported it; fewer is a warning, not proof. */
export const CONFIRMED_AT = NUMBER_CONFIRMED_AT; // set in ai/guardrails.js

/** "+91 98XXX XX210" for Indian mobiles; otherwise all but the last 3 digits hidden. */
export function maskNumber(n) {
  if (n.length === 10) return `+91 ${n.slice(0, 2)}XXX XX${n.slice(7)}`;
  return `${'X'.repeat(n.length - 3)}${n.slice(-3)}`;
}

const hashNumber = (n) => createHmac('sha256', key()).update(n).digest('hex');
const orgOf = (householdId) =>
  getDb().prepare('SELECT h.org_id, o.demo FROM households h LEFT JOIN orgs o ON o.id = h.org_id WHERE h.id = ?').get(householdId) || {};
/** Who is looking: a family member (their household and its partner) or a partner admin. */
export function familyViewer(member) {
  const org = orgOf(member.household_id);
  return { householdId: member.household_id, orgId: org.org_id || null, demo: member.relation === 'demo' || org.demo === 1 };
}
/** The elder's paired phone sees what its own family sees (demo phones only the demo). */
export function deviceViewer(device) {
  const org = orgOf(device.household_id);
  const demoMember = getDb()
    .prepare("SELECT 1 FROM members WHERE household_id = ? AND relation = 'demo' LIMIT 1")
    .get(device.household_id);
  return { householdId: device.household_id, orgId: org.org_id || null, demo: !!demoMember || org.demo === 1 };
}
export function partnerViewer(admin) {
  const org = getDb().prepare('SELECT demo FROM orgs WHERE id = ?').get(admin.org_id);
  return { orgId: admin.org_id, demo: org?.demo === 1 };
}

// Demo data (demo families, demo partners: one copy per visitor) only ever counts
// inside that same demo, so it can't inflate or invent reports for real users.
const DEMO_HH =
  "SELECT household_id FROM members WHERE relation = 'demo' UNION SELECT id FROM households WHERE org_id IN (SELECT id FROM orgs WHERE demo = 1)";
// Demo viewers also see the shared demo network below.
export const DEMO_NET_ORG = 'org_demo_network';
const VISIBLE = `(r.household_id NOT IN (${DEMO_HH}) OR r.household_id = :hh
  OR r.household_id IN (SELECT id FROM households WHERE org_id = :org)
  OR (:demo = 1 AND r.household_id IN (SELECT id FROM households WHERE org_id = '${DEMO_NET_ORG}')))`;
// The scam type a viewer sees comes from the reports they can see (latest first),
// so a demo report can never relabel a real number.
const VISIBLE_TYPE = `(SELECT r2.scam_type FROM scam_number_reports r2
   WHERE r2.hash = n.hash AND r2.scam_type IS NOT NULL AND ${VISIBLE.replaceAll('r.household_id', 'r2.household_id')}
   ORDER BY r2.created_at DESC LIMIT 1)`;
const viewerParams = (viewer = {}) => ({ hh: viewer.householdId || '', org: viewer.orgId || '', demo: viewer.demo ? 1 : 0 });

// The demo network: made-up families (in a made-up demo org, never counted anywhere
// real) who reported a few fixed numbers. Every demo family and demo partner sees
// them, so a presenter can type +91 55500 12345 and show the network effect.
// Numbers starting with 5 are not Indian mobile numbers, so they can't be anyone's.
export const DEMO_NET_NUMBERS = [
  ['5550012345', 9, 'digital_arrest'],
  ['5550067890', 6, 'fake_kyc'],
  ['5550019300', 4, 'parcel_drugs'],
];
export function ensureDemoNetwork(t = now()) {
  const d = getDb();
  const families = Math.max(...DEMO_NET_NUMBERS.map((x) => x[1]));
  if (!d.prepare('SELECT 1 FROM orgs WHERE id = ?').get(DEMO_NET_ORG)) {
    d.prepare("INSERT INTO orgs (id, name, kind, demo, created_at) VALUES (?, 'Demo network', 'ngo', 1, ?)").run(DEMO_NET_ORG, t);
    const add = d.prepare(
      "INSERT INTO households (id, created_at, elder_name, elder_lang, checkin_by, org_id) VALUES (?, ?, 'Demo elder', 'hi', '', ?)",
    );
    for (let i = 0; i < families; i++) add.run(`hh_demo_net_${i}`, t, DEMO_NET_ORG);
  }
  // Keep the reports fresh (within the last few days), however long the server has run.
  const newest = d
    .prepare(`SELECT MAX(created_at) AS t FROM scam_number_reports WHERE household_id LIKE 'hh_demo_net_%'`)
    .get().t;
  if (newest && t - newest < 86400000) return;
  d.prepare(`DELETE FROM scam_number_reports WHERE household_id LIKE 'hh_demo_net_%'`).run();
  DEMO_NET_NUMBERS.forEach(([number, count, type], n) => {
    for (let i = 0; i < count; i++)
      recordReport({ number, householdId: `hh_demo_net_${i}`, scamType: type, at: t - (n * 2 + i * 0.4) * 3600000 });
  });
}

/** How the network sees a number. Never returns the number itself. */
function describe(hash, viewer) {
  const row = getDb()
    .prepare(
      `SELECT n.masked, ${VISIBLE_TYPE} AS scam_type, MIN(r.created_at) AS first_at, MAX(r.created_at) AS last_at, COUNT(*) AS families
         FROM scam_numbers n JOIN scam_number_reports r ON r.hash = n.hash
        WHERE n.hash = :hash AND ${VISIBLE} GROUP BY n.hash`,
    )
    .get({ hash, ...viewerParams(viewer) });
  if (!row) return null;
  return {
    masked: row.masked,
    families: row.families,
    confirmed: row.families >= CONFIRMED_AT,
    scamType: row.scam_type,
    firstAt: row.first_at,
    lastAt: row.last_at,
  };
}

/** Anyone signed in (family or partner) may check a number. */
export function checkNumber(number, viewer = {}) {
  const n = normaliseNumber(number);
  if (!n) throw new HttpError(400, 'bad_number');
  if (isTollFree(n)) return { reported: false, tollFree: true, masked: maskNumber(n), families: 0, confirmed: false };
  const found = describe(hashNumber(n), viewer);
  return found ? { reported: true, ...found } : { reported: false, masked: maskNumber(n), families: 0, confirmed: false };
}

// Digits in Indian scripts (and Urdu's): Gemini may write a spoken number as ९८७… or ௯௮௭…
const DIGIT_ZEROS = [0x0660, 0x06f0, 0x0966, 0x09e6, 0x0a66, 0x0ae6, 0x0b66, 0x0be6, 0x0c66, 0x0ce6, 0x0d66];
const asciiDigits = (s) =>
  s.replace(/[٠-٩۰-۹०-९০-৯੦-੯૦-૯୦-୯௦-௯౦-౯೦-೯൦-൯]/g, (c) => {
    const cp = c.codePointAt(0);
    return String(cp - DIGIT_ZEROS.find((z) => cp >= z && cp <= z + 9));
  });

/** Phone numbers said in a call description (at most 3), canonical form. Amounts are too short to match. */
export function numbersIn(text, max = 3) {
  const found = [];
  for (const m of asciiDigits(String(text || '')).matchAll(/\+?\d[\d \t-]{8,20}\d/g)) {
    const n = normaliseNumber(m[0]);
    if (n && n.length >= 10 && !found.includes(n)) found.push(n);
    if (found.length >= max) break;
  }
  return found;
}

/**
 * The elder said the number that called: what the network knows about it, for the
 * verdict rules and the tech trace. Only the masked form leaves; nothing is stored.
 * @returns {null | {masked:string, reported:boolean, families:number, confirmed:boolean, scamType?:string, tollFree?:boolean}}
 */
export function numberSignal(transcript, viewer = {}) {
  const heard = numbersIn(transcript).map((n) => checkNumber(n, viewer));
  return heard.find((h) => h.reported) || heard[0] || null;
}

/** Store one household's report of a number. @returns {{hash: string, added: boolean}} */
export function recordReport({ number, householdId, scamType = null, at = now() }) {
  const n = normaliseNumber(number);
  if (!n) throw new HttpError(400, 'bad_number');
  if (isTollFree(n)) throw new HttpError(400, 'toll_free');
  const type = SCAM_TYPES.includes(scamType) && scamType !== 'none' ? scamType : null;
  const hash = hashNumber(n);
  const d = getDb();
  d.prepare(
    `INSERT INTO scam_numbers (hash, masked, scam_type, first_at, last_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(hash) DO UPDATE SET first_at = MIN(first_at, excluded.first_at), last_at = MAX(last_at, excluded.last_at),
       scam_type = COALESCE(excluded.scam_type, scam_type)`,
  ).run(hash, maskNumber(n), type, Math.round(at), Math.round(at));
  const added = d
    .prepare('INSERT OR IGNORE INTO scam_number_reports (hash, household_id, scam_type, created_at) VALUES (?, ?, ?, ?)')
    .run(hash, householdId, type, Math.round(at)).changes;
  return { hash, added: added > 0 };
}

/** A family member reports the number that called their parent. */
export function reportNumber(member, body) {
  const { hash, added } = recordReport({ number: body?.number, householdId: member.household_id, scamType: body?.scamType });
  const out = describe(hash, familyViewer(member));
  if (added) publishToOrg(member.household_id, 'number', { at: out.lastAt, masked: out.masked, families: out.families });
  return { ok: true, alreadyReported: !added, ...out };
}

/**
 * Numbers reported across the network in the last `days` (masked), newest first:
 * what is calling people right now. With how many families reported each, and
 * how many of those are this partner's own.
 */
export function topNumbers(viewer = {}, { days = 30, limit = 15 } = {}) {
  const since = now() - days * 86400000;
  const p = { ...viewerParams(viewer), since, limit };
  const rows = getDb()
    .prepare(
      `SELECT substr(n.hash, 1, 12) AS id, n.masked, ${VISIBLE_TYPE} AS scam_type, MIN(r.created_at) AS first_at, MAX(r.created_at) AS last_at,
              COUNT(*) AS families,
              SUM(CASE WHEN r.household_id IN (SELECT id FROM households WHERE org_id = :org) THEN 1 ELSE 0 END) AS mine
         FROM scam_numbers n JOIN scam_number_reports r ON r.hash = n.hash
        WHERE r.created_at >= :since AND ${VISIBLE}
        GROUP BY n.hash
        ORDER BY last_at DESC
        LIMIT :limit`,
    )
    .all(p);
  const totals = getDb()
    .prepare(
      `SELECT COUNT(DISTINCT r.hash) AS numbers, COUNT(*) AS reports, COUNT(DISTINCT r.household_id) AS families
         FROM scam_number_reports r WHERE r.created_at >= :since AND ${VISIBLE}`,
    )
    .get({ ...viewerParams(viewer), since });
  return {
    days,
    totalNumbers: totals.numbers,
    reports: totals.reports,
    families: totals.families,
    numbers: rows.map((r) => ({
      id: r.id, // a stable key for lists (two numbers can share a masked form)
      masked: r.masked,
      families: r.families,
      confirmed: r.families >= CONFIRMED_AT,
      mine: r.mine || 0,
      scamType: r.scam_type,
      firstAt: r.first_at,
      lastAt: r.last_at,
    })),
  };
}
