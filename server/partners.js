// Partner console: banks, insurers, care homes, NGOs and resident associations
// enroll many elders and pay per protected elder. What a partner can see:
//  - totals and trends across their elders: checks, scams caught, scam types,
//    languages, time to verdict, family alerts sent. Counts only.
//  - a roster with safety status (phone connected, today's check-in, needs help,
//    open alerts as a number), ONLY for households whose family agreed to share.
// What a partner never sees: what was said on a call, alert summaries, family
// replies, check-in notes or moods, phone numbers, or anything about family members.
import { LANGS } from '../src/lib/languages.js';
import { getDb, hashToken, newCode, newId, newToken, now } from './db.js';
import { HttpError } from './households.js';
import { publish } from './live.js';
import { SCAM_TYPES } from './prompt.js';
import { istClock, istDayStart } from './checkin.js';

export const ORG_KINDS = ['bank', 'insurer', 'care', 'ngo', 'rwa'];
const ENROLL_TTL_MS = 90 * 86400000; // an enrollment link works for 90 days
const DAY = 86400000;
const WINDOW_DAYS = 30; // matches RETENTION_DAYS: older events are already deleted
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};
const round1 = (x) => (x == null ? null : Math.round(x * 10) / 10);

// ---------- Auth and sign-up ------------------------------------------------------

export function partnerByToken(token) {
  if (!token) return null;
  return (
    getDb()
      .prepare('SELECT a.id, a.org_id, a.name FROM org_admins a WHERE a.token_hash = ?')
      .get(hashToken(token)) || null
  );
}

/** A partner signs up: the organisation and its first admin. */
export function createOrg(body, { demo = false } = {}) {
  const name = str(body?.name, 80);
  const adminName = str(body?.adminName, 60);
  if (!name || !adminName) throw new HttpError(400, 'names_required');
  if (!ORG_KINDS.includes(body?.kind)) throw new HttpError(400, 'bad_kind');
  const db = getDb();
  const orgId = newId('org');
  const token = newToken();
  db.prepare('INSERT INTO orgs (id, name, kind, demo, created_at) VALUES (?, ?, ?, ?, ?)').run(orgId, name, body.kind, demo ? 1 : 0, now());
  db.prepare('INSERT INTO org_admins (id, org_id, name, token_hash, created_at) VALUES (?, ?, ?, ?, ?)').run(
    newId('adm'),
    orgId,
    adminName,
    hashToken(token),
    now(),
  );
  return { orgId, token };
}

// ---------- Enrollment links ---------------------------------------------------------

const enrollOut = (c) => ({ code: c.code, expiresAt: c.expires_at, path: `/family?org=${c.code}` });

/** The partner's current enrollment link (made on first use). */
export function currentEnrollCode(admin) {
  const c = getDb().prepare('SELECT * FROM org_codes WHERE org_id = ? AND expires_at > ?').get(admin.org_id, now());
  return c ? enrollOut(c) : newEnrollCode(admin);
}

/** Replace the link (the old one stops working). */
export function newEnrollCode(admin) {
  const db = getDb();
  db.prepare('DELETE FROM org_codes WHERE org_id = ?').run(admin.org_id);
  let code;
  do code = newCode(8);
  while (db.prepare('SELECT 1 FROM org_codes WHERE code = ?').get(code));
  const c = { code, org_id: admin.org_id, expires_at: now() + ENROLL_TTL_MS };
  db.prepare('INSERT INTO org_codes (code, org_id, expires_at) VALUES (?, ?, ?)').run(c.code, c.org_id, c.expires_at);
  return enrollOut(c);
}

/** Public: what a family sees before enrolling ("Protected by <name>"). */
export function describeCode(code) {
  const o = getDb()
    .prepare('SELECT o.name, o.kind, o.demo FROM org_codes c JOIN orgs o ON o.id = c.org_id WHERE c.code = ? AND c.expires_at > ?')
    .get(str(code, 12).toUpperCase(), now());
  if (!o) throw new HttpError(404, 'partner_code_invalid');
  // demo: a made-up partner. A family that joins it is part of the demo (deleted after 30 days).
  return { name: o.name, kind: o.kind, demo: o.demo === 1 };
}

// ---------- What the console shows --------------------------------------------------

function orgRow(admin) {
  return getDb().prepare('SELECT * FROM orgs WHERE id = ?').get(admin.org_id);
}

function checksSince(orgId, since) {
  return getDb()
    .prepare(
      `SELECT e.created_at, e.risk, e.scam_type, e.language, e.latency_ms, e.source FROM events e
       JOIN households h ON h.id = e.household_id
       WHERE h.org_id = ? AND e.type = 'check' AND e.created_at >= ? ORDER BY e.created_at`,
    )
    .all(orgId, since);
}

/** Golden hour: the elder said a code, PIN or app had already gone to the caller. */
function atRiskSince(orgId, since) {
  return getDb()
    .prepare(
      `SELECT e.created_at, e.scam_type, e.language, e.source FROM events e
       JOIN households h ON h.id = e.household_id
       WHERE h.org_id = ? AND e.type = 'at_risk' AND e.created_at >= ? ORDER BY e.created_at`,
    )
    .all(orgId, since);
}

function alertsSince(orgId, since) {
  return getDb()
    .prepare(
      `SELECT a.created_at, a.urgent, MIN(r.created_at) AS first_reply FROM alerts a
       JOIN households h ON h.id = a.household_id
       LEFT JOIN replies r ON r.alert_id = a.id
       WHERE h.org_id = ? AND a.created_at >= ? GROUP BY a.id`,
    )
    .all(orgId, since);
}

const flagged = (c) => c.risk === 'scam' || c.risk === 'suspicious';
const typeOf = (c) => (c.scam_type && c.scam_type !== 'none' ? c.scam_type : 'other');
// On the radar a scam type counts only when the call was judged a scam. A "be careful"
// call's type is the AI's guess (a real LIC reminder can come back as "fake KYC"), so
// those go in their own row and never make a scam type look like it is rising.
const radarType = (c) => (c.risk === 'scam' ? typeOf(c) : 'unclear');
const NO_TREND = new Set(['other', 'unclear']);

/** Headline numbers, a 30-day daily series and the latest checks (no words). */
export function overview(admin, t = now()) {
  const db = getDb();
  const org = orgRow(admin);
  const start = istDayStart(t) - (WINDOW_DAYS - 1) * DAY;
  const hh = db.prepare('SELECT id, org_share FROM households WHERE org_id = ?').all(org.id);
  const connected = db
    .prepare('SELECT COUNT(DISTINCT d.household_id) AS n FROM devices d JOIN households h ON h.id = d.household_id WHERE h.org_id = ?')
    .get(org.id).n;
  const checkedInToday = db
    .prepare('SELECT COUNT(DISTINCT c.household_id) AS n FROM checkins c JOIN households h ON h.id = c.household_id WHERE h.org_id = ? AND c.created_at >= ?')
    .get(org.id, istDayStart(t)).n;
  const checks = checksSince(org.id, start);
  const alerts = alertsSince(org.id, start);
  const atRisk = atRiskSince(org.id, start);
  const replyMinutes = alerts.filter((a) => a.first_reply).map((a) => (a.first_reply - a.created_at) / 60000);

  const days = Array.from({ length: WINDOW_DAYS }, (_, i) => ({ day: start + i * DAY, checks: 0, scams: 0, suspicious: 0 }));
  for (const c of checks) {
    const d = days[Math.floor((c.created_at - start) / DAY)];
    if (!d) continue;
    d.checks++;
    if (c.risk === 'scam') d.scams++;
    if (c.risk === 'suspicious') d.suspicious++;
  }
  const byRisk = { scam: 0, suspicious: 0, safe: 0 };
  for (const c of checks) if (c.risk in byRisk) byRisk[c.risk]++;
  const latency = median(checks.map((c) => c.latency_ms).filter((x) => x != null));

  return {
    org: { name: org.name, kind: org.kind, plan: org.plan, demo: !!org.demo, createdAt: org.created_at },
    me: { name: admin.name },
    windowDays: WINDOW_DAYS,
    elders: hh.length,
    connected,
    sharing: hh.filter((h) => h.org_share).length,
    checkedInToday,
    checks: checks.length,
    byRisk,
    medianVerdictSeconds: latency == null ? null : round1(latency / 1000),
    alertsSent: alerts.length,
    alertsAnswered: replyMinutes.length,
    medianReplyMinutes: replyMinutes.length ? round1(median(replyMinutes)) : null,
    // Call Guard: scams caught while the call was still going on.
    liveCatches: checks.filter((c) => c.source === 'guard' && c.risk === 'scam').length,
    // Golden hour: a code, PIN or app had already gone to the caller; steps spoken at once.
    moneyAtRisk: atRisk.length,
    moneyAtRiskFamilyTold: alerts.filter((a) => a.urgent === 1).length,
    // Spoken warnings this partner sent to its elders' phones.
    warningsSent: db.prepare('SELECT COUNT(*) AS n FROM org_warnings WHERE org_id = ? AND created_at >= ?').get(org.id, start).n,
    // Scam Number Network: numbers this partner's families flagged for everyone.
    numbersReported: db
      .prepare(
        'SELECT COUNT(DISTINCT r.hash) AS n FROM scam_number_reports r JOIN households h ON h.id = r.household_id WHERE h.org_id = ? AND r.created_at >= ?',
      )
      .get(org.id, start).n,
    days,
    // Newest first. The sort is stable, so events of the same millisecond stay newest first,
    // with "money at risk" above the check it belongs to.
    recent: [
      ...atRisk
        .slice(-15)
        .reverse()
        .map((e) => ({
          at: e.created_at,
          risk: 'scam',
          scamType: typeOf(e),
          language: e.language,
          live: e.source === 'guard',
          helpline: e.source === 'ivr',
          atRisk: true,
        })),
      ...checks.slice(-15).reverse().map((c) => ({
        at: c.created_at,
        risk: c.risk,
        scamType: c.risk === 'safe' ? null : typeOf(c),
        language: c.language,
        live: c.source === 'guard',
        helpline: c.source === 'ivr',
      })),
    ]
      .sort((a, b) => b.at - a.at)
      .slice(0, 15),
  };
}

/**
 * Scam Radar: flagged calls (scam or suspicious) by type over the last 4 weeks
 * ("be careful" calls in one row of their own, see radarType).
 * "Rising" = this week is at least 3 and more than 1.5x the average of the 3 weeks before.
 */
export function radar(admin, t = now()) {
  const org = orgRow(admin);
  const WEEKS = 4;
  const start = t - WEEKS * 7 * DAY;
  const checks = checksSince(org.id, start);
  const types = new Map();
  const langs = new Map();
  for (const c of checks) {
    const w = Math.min(WEEKS - 1, Math.floor((c.created_at - start) / (7 * DAY)));
    if (c.language) {
      const l = langs.get(c.language) || { lang: c.language, name: LANGS[c.language]?.name || c.language, checks: 0, flagged: 0 };
      l.checks++;
      if (flagged(c)) l.flagged++;
      langs.set(c.language, l);
    }
    if (!flagged(c)) continue;
    const k = radarType(c);
    const row = types.get(k) || { type: k, weekly: Array(WEEKS).fill(0), scam: 0, suspicious: 0 };
    row.weekly[w]++;
    row[c.risk]++;
    types.set(k, row);
  }
  const out = [...types.values()].map((r) => {
    const thisWeek = r.weekly[WEEKS - 1];
    const before = r.weekly.slice(0, WEEKS - 1).reduce((a, b) => a + b, 0) / (WEEKS - 1);
    return { ...r, total: r.weekly.reduce((a, b) => a + b, 0), thisWeek, rising: !NO_TREND.has(r.type) && thisWeek >= 3 && thisWeek > 1.5 * before };
  });
  out.sort((a, b) => b.total - a.total);
  return {
    weeks: WEEKS,
    weekStarts: Array.from({ length: WEEKS }, (_, i) => start + i * 7 * DAY),
    flagged: out.reduce((n, r) => n + r.total, 0),
    types: out,
    languages: [...langs.values()].sort((a, b) => b.checks - a.checks),
  };
}

const STATUS_ORDER = { help: 0, missed: 1, alert: 2, waiting: 3, ok: 4, no_phone: 5 };

/** Safety status of each household that agreed to share. Never mood words, notes or call details. */
export function roster(admin, t = now()) {
  const db = getDb();
  const today = istDayStart(t);
  const clock = istClock(t);
  const rows = db
    .prepare(
      `SELECT h.id, h.elder_name, h.elder_lang, h.checkin_by,
        (SELECT COUNT(*) FROM devices d WHERE d.household_id = h.id) AS phones,
        (SELECT MAX(last_seen) FROM devices d WHERE d.household_id = h.id) AS last_seen,
        (SELECT MAX(created_at) FROM checkins c WHERE c.household_id = h.id) AS last_checkin,
        (SELECT needs_help FROM checkins c WHERE c.household_id = h.id ORDER BY created_at DESC LIMIT 1) AS needs_help,
        (SELECT COUNT(*) FROM alerts a WHERE a.household_id = h.id AND a.status != 'resolved' AND a.created_at >= ?) AS open_alerts
       FROM households h WHERE h.org_id = ? AND h.org_share = 1`,
    )
    .all(t - 7 * DAY, admin.org_id);
  const hidden = db.prepare('SELECT COUNT(*) AS n FROM households WHERE org_id = ? AND org_share = 0').get(admin.org_id).n;
  const elders = rows.map((r) => {
    const checkedIn = (r.last_checkin || 0) >= today;
    let status = 'ok';
    if (!r.phones) status = 'no_phone';
    else if (checkedIn && r.needs_help) status = 'help';
    else if (!checkedIn && r.checkin_by && clock >= r.checkin_by) status = 'missed';
    else if (r.open_alerts) status = 'alert';
    else if (!checkedIn) status = 'waiting';
    return {
      ref: r.id.slice(-6),
      name: r.elder_name,
      language: LANGS[r.elder_lang]?.name || r.elder_lang,
      status,
      checkinBy: r.checkin_by,
      checkedInToday: checkedIn,
      lastCheckin: r.last_checkin || null,
      lastActive: r.last_seen || null,
      openAlerts: r.open_alerts,
    };
  });
  elders.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.name.localeCompare(b.name));
  const counts = {};
  for (const e of elders) counts[e.status] = (counts[e.status] || 0) + 1;
  return { elders, counts, hidden };
}

/** A printable impact report for the last 30 days (for CSR / ESG / board reporting). */
export function report(admin, t = now()) {
  const o = overview(admin, t);
  const r = radar(admin, t);
  const db = getDb();
  const start = o.days[0].day;
  // Check-in rate: days with a check-in / days with a connected phone, across elders.
  const checkinDays = db
    .prepare(
      `SELECT COUNT(DISTINCT c.household_id || ':' || ((c.created_at + 19800000) / 86400000)) AS n
       FROM checkins c JOIN households h ON h.id = c.household_id WHERE h.org_id = ? AND c.created_at >= ?`,
    )
    .get(admin.org_id, start).n;
  const phoneDays = db
    .prepare(
      `SELECT d.household_id, MIN(d.created_at) AS since FROM devices d JOIN households h ON h.id = d.household_id
       WHERE h.org_id = ? GROUP BY d.household_id`,
    )
    .all(admin.org_id)
    .reduce((n, d) => n + Math.max(1, Math.ceil((t - Math.max(start, d.since)) / DAY)), 0);
  return {
    period: { from: start, to: t },
    org: o.org,
    elders: o.elders,
    connected: o.connected,
    checks: o.checks,
    byRisk: o.byRisk,
    medianVerdictSeconds: o.medianVerdictSeconds,
    alertsSent: o.alertsSent,
    alertsAnswered: o.alertsAnswered,
    medianReplyMinutes: o.medianReplyMinutes,
    checkinRate: phoneDays ? Math.min(1, checkinDays / phoneDays) : null,
    liveCatches: o.liveCatches,
    moneyAtRisk: o.moneyAtRisk,
    moneyAtRiskFamilyTold: o.moneyAtRiskFamilyTold,
    numbersReported: o.numbersReported,
    warningsSent: o.warningsSent,
    topTypes: r.types.filter((x) => x.type !== 'unclear').slice(0, 6).map((x) => ({ type: x.type, total: x.total, rising: x.rising })),
    languages: r.languages,
  };
}

// ---------- Warn every enrolled elder ------------------------------------------

const WARN_GAP_MS = 6 * 3600000; // one warning per scam type every 6 hours (demo partners: 1 minute)

/**
 * A scam is rising: speak a warning on every enrolled elder's phone, in their own
 * language. The partner picks only the scam type; the words are fixed, pre-written
 * text on the phone (src/lib/i18n.js, warn_*), so nobody can make an elder's phone
 * say anything else. Phones that are offline hear it when next opened (48 hours).
 */
export function sendWarning(admin, body) {
  const type = SCAM_TYPES.includes(body?.scamType) && !['none', 'other'].includes(body.scamType) ? body.scamType : null;
  if (!type) throw new HttpError(400, 'bad_scam_type');
  const db = getDb();
  const org = db.prepare('SELECT id, name, demo FROM orgs WHERE id = ?').get(admin.org_id);
  const t = now();
  const gap = org.demo ? 60000 : WARN_GAP_MS;
  if (db.prepare('SELECT 1 FROM org_warnings WHERE org_id = ? AND scam_type = ? AND created_at > ?').get(org.id, type, t - gap))
    throw new HttpError(429, 'warned_recently');
  const id = newId('warn');
  db.prepare('INSERT INTO org_warnings (id, org_id, scam_type, created_at) VALUES (?, ?, ?, ?)').run(id, org.id, type, t);
  const households = db.prepare('SELECT id FROM households WHERE org_id = ?').all(org.id);
  const phones = db
    .prepare('SELECT COUNT(*) AS n FROM devices d JOIN households h ON h.id = d.household_id WHERE h.org_id = ?')
    .get(org.id).n;
  const warning = { id, from: org.name, scamType: type, at: t };
  let live = 0;
  for (const h of households) {
    live += publish('device', h.id, 'warning', warning); // spoken now on open phones
    publish('household', h.id, 'warning', warning); // the family sees it was sent
  }
  publish('org', org.id, 'warning', { at: t, scamType: type, elders: households.length });
  return { ok: true, id, scamType: type, elders: households.length, phones, live };
}

/** The newest warning (last 48 hours) for a household's phone, or null. */
export function latestWarning(orgId, t = now()) {
  if (!orgId) return null;
  const w = getDb()
    .prepare(
      `SELECT w.id, w.scam_type, w.created_at, o.name FROM org_warnings w JOIN orgs o ON o.id = w.org_id
        WHERE w.org_id = ? AND w.created_at > ? ORDER BY w.created_at DESC LIMIT 1`,
    )
    .get(orgId, t - 48 * 3600000);
  return w ? { id: w.id, from: w.name, scamType: w.scam_type, at: w.created_at } : null;
}
