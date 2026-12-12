// A household = one elder + their family members + the elder's phone(s).
// Family members use the Family app (token per member). The elder's phone is a
// paired "device" (token per device), paired by scanning a QR code from the
// Family app. All functions return plain data; HTTP lives in router.js.
import { isLang, LANGS } from '../src/lib/languages.js';
import { dropHouseholds, getDb, hashToken, newCode, newId, newToken, now } from './db.js';
import { checkedInToday, recentCheckins, setCheckinTime } from './checkin.js';
import { publish } from './live.js';
import { SCAM_TYPES } from './prompt.js';
import { latestWarning } from './partners.js';

const PAIR_TTL_MS = 15 * 60 * 1000; // a QR code is valid for 15 minutes
const INVITE_TTL_MS = 2 * 86400000; // an invite link works once, for 2 days
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export class HttpError extends Error {
  constructor(status, error) {
    super(error);
    this.status = status;
    this.error = error;
  }
}

// ---------- Auth ----------------------------------------------------------------

export function memberByToken(token) {
  if (!token) return null;
  return getDb().prepare('SELECT * FROM members WHERE token_hash = ?').get(hashToken(token)) || null;
}

/** Is this phone still paired (not removed by the family, household not deleted)? */
export const devicePaired = (id) => !!getDb().prepare('SELECT 1 FROM devices WHERE id = ?').get(id);

export function deviceByToken(token) {
  if (!token) return null;
  const d = getDb().prepare('SELECT * FROM devices WHERE token_hash = ?').get(hashToken(token));
  if (d) getDb().prepare('UPDATE devices SET last_seen = ? WHERE id = ?').run(now(), d.id);
  return d || null;
}

// ---------- Household and members ---------------------------------------------

// "demo" marks made-up data (left out of every real count, purged after 30 days):
// only the demo builders may set it, never a sign-up request.
const relationOf = (body, internal) => {
  const r = str(body?.relation, 30);
  return r.toLowerCase() === 'demo' && !internal ? '' : r;
};

/** The family member who sets it up creates the household. `internal`: the demo builders. */
export function createHousehold(body, { internal = false } = {}) {
  const elderName = str(body?.elderName, 60);
  const memberName = str(body?.memberName, 60);
  const elderLang = isLang(body?.elderLang) ? body.elderLang : 'en';
  if (!elderName || !memberName) throw new HttpError(400, 'names_required');
  const db = getDb();
  // Enrolled through a partner's link (a bank, care home...): remember which one, and
  // whether the family agreed to share safety status (on unless they untick it).
  const org = body?.orgCode ? orgForCode(body.orgCode) : null;
  if (body?.orgCode && !org) throw new HttpError(404, 'partner_code_invalid');
  const householdId = newId('hh');
  const token = newToken();
  db.prepare(
    'INSERT INTO households (id, created_at, elder_name, elder_lang, elder_phone, org_id, org_share) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(householdId, now(), elderName, elderLang, str(body?.elderPhone, 20), org?.id ?? null, org && body?.orgShare !== false ? 1 : 0);
  const memberId = insertMember(householdId, memberName, relationOf(body, internal), str(body?.phone, 20), token);
  return { householdId, memberId, token };
}

/** A partner's enrollment code -> the partner (or null if unknown or expired). */
export function orgForCode(code) {
  return (
    getDb()
      .prepare('SELECT o.* FROM org_codes c JOIN orgs o ON o.id = c.org_id WHERE c.code = ? AND c.expires_at > ?')
      .get(str(code, 12).toUpperCase(), now()) || null
  );
}

/** The partner a household was enrolled by, if any: { id, name, kind } plus the family's share choice. */
export function householdOrg(householdId) {
  const r = getDb()
    .prepare('SELECT o.id, o.name, o.kind, h.org_share FROM households h JOIN orgs o ON o.id = h.org_id WHERE h.id = ?')
    .get(householdId);
  return r ? { id: r.id, name: r.name, kind: r.kind, share: !!r.org_share } : null;
}

/** Tell a partner's open console that something changed (counts only, never words). */
export function publishToOrg(householdId, event, data) {
  const org = householdId ? householdOrg(householdId) : null;
  return org ? publish('org', org.id, event, data) : 0;
}

function insertMember(householdId, name, relation, phone, token) {
  const id = newId('mem');
  getDb()
    .prepare('INSERT INTO members (id, household_id, name, relation, phone, token_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, householdId, name, relation, phone, hashToken(token), now());
  return id;
}

export function updateHousehold(member, body) {
  const db = getDb();
  const h = db.prepare('SELECT * FROM households WHERE id = ?').get(member.household_id);
  const elderName = str(body?.elderName, 60) || h.elder_name;
  const elderLang = isLang(body?.elderLang) ? body.elderLang : h.elder_lang;
  const voiceMode = ['auto', 'cloud'].includes(body?.voiceMode) ? body.voiceMode : h.voice_mode;
  db.prepare('UPDATE households SET elder_name = ?, elder_lang = ?, voice_mode = ? WHERE id = ?').run(
    elderName,
    elderLang,
    voiceMode,
    h.id,
  );
  if (typeof body?.checkinBy === 'string') setCheckinTime(member, body.checkinBy);
  if ([1, 1.15, 1.3].includes(body?.textScale))
    db.prepare('UPDATE households SET text_scale = ? WHERE id = ?').run(body.textScale, h.id);
  if (typeof body?.elderPhone === 'string')
    db.prepare('UPDATE households SET elder_phone = ? WHERE id = ?').run(str(body.elderPhone, 20), h.id);
  if (typeof body?.orgShare === 'boolean')
    db.prepare('UPDATE households SET org_share = ? WHERE id = ?').run(body.orgShare ? 1 : 0, h.id);
  if (typeof body?.guardSpeaks === 'boolean')
    db.prepare('UPDATE households SET guard_speaks = ? WHERE id = ?').run(body.guardSpeaks ? 1 : 0, h.id);
  if (body?.me) {
    const name = str(body.me.name, 60) || member.name;
    const phone = typeof body.me.phone === 'string' ? str(body.me.phone, 20) : member.phone;
    db.prepare('UPDATE members SET name = ?, phone = ? WHERE id = ?').run(name, phone, member.id);
  }
  return { ok: true };
}

function issueCode(householdId, kind, ttl) {
  const db = getDb();
  // A new QR code replaces the old one. Invites don't: each person gets their own link.
  if (kind === 'pair') db.prepare("DELETE FROM codes WHERE household_id = ? AND kind = 'pair'").run(householdId);
  let code;
  do code = newCode(kind === 'pair' ? 6 : 8);
  while (db.prepare('SELECT 1 FROM codes WHERE code = ?').get(code));
  const expiresAt = now() + ttl;
  db.prepare('INSERT INTO codes (code, kind, household_id, expires_at) VALUES (?, ?, ?, ?)').run(code, kind, householdId, expiresAt);
  return { code, expiresAt };
}

function takeCode(code, kind) {
  const db = getDb();
  const c = db.prepare('SELECT * FROM codes WHERE code = ? AND kind = ?').get(str(code, 12).toUpperCase(), kind);
  if (!c || c.expires_at < now()) throw new HttpError(404, 'code_invalid_or_expired');
  return c;
}

/** Family app: a code (shown as a QR) to connect the elder's phone. */
export const createPairCode = (member) => issueCode(member.household_id, 'pair', PAIR_TTL_MS);

/** Elder's phone: exchange the code for a device token. Single use. */
export function pairDevice(body) {
  const c = takeCode(body?.code, 'pair');
  const db = getDb();
  db.prepare('DELETE FROM codes WHERE code = ?').run(c.code);
  const token = newToken();
  const id = newId('dev');
  db.prepare('INSERT INTO devices (id, household_id, token_hash, label, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?)').run(
    id,
    c.household_id,
    hashToken(token),
    str(body?.label, 40),
    now(),
    now(),
  );
  return { deviceId: id, token, profile: deviceProfile({ household_id: c.household_id }) };
}

/** Family app: a link to add one more family member (single use: a forwarded link can't be reused). */
export const createInvite = (member) => issueCode(member.household_id, 'invite', INVITE_TTL_MS);

export function joinInvite(body) {
  const c = takeCode(body?.code, 'invite');
  const name = str(body?.name, 60);
  if (!name) throw new HttpError(400, 'name_required');
  getDb().prepare('DELETE FROM codes WHERE code = ?').run(c.code);
  const token = newToken();
  const memberId = insertMember(c.household_id, name, relationOf(body, false), str(body?.phone, 20), token);
  return { householdId: c.household_id, memberId, token };
}

/**
 * "Delete everything": the household and all its data, for every member and
 * phone in it. Their tokens stop working at once; open apps are told.
 */
export function deleteHousehold(member, body) {
  if (body?.confirm !== true) throw new HttpError(400, 'confirm_required');
  const id = member.household_id;
  dropHouseholds([id]);
  publish('device', id, 'deleted', {});
  publish('household', id, 'deleted', {});
  return { ok: true, deleted: true };
}

export function removeDevice(member, deviceId) {
  getDb().prepare('DELETE FROM devices WHERE id = ? AND household_id = ?').run(str(deviceId, 40), member.household_id);
  publish('device', member.household_id, 'removed', {}); // the removed phone hears "deleted" (router.js)
  return { ok: true };
}

// ---------- What each side sees --------------------------------------------------

/** What the elder's phone needs: their language and who is looking after them. */
export function deviceProfile(device) {
  const db = getDb();
  const h = db.prepare('SELECT * FROM households WHERE id = ?').get(device.household_id);
  const members = db
    .prepare('SELECT name, relation, phone FROM members WHERE household_id = ? ORDER BY created_at')
    .all(device.household_id);
  const hasVoice = !!db.prepare('SELECT 1 FROM voices WHERE household_id = ?').get(device.household_id);
  return {
    elderName: h.elder_name,
    elderLang: h.elder_lang,
    voiceMode: h.voice_mode,
    family: members.map((m) => ({ name: m.name, relation: m.relation, phone: m.phone })),
    hasVoice,
    checkinBy: h.checkin_by,
    checkedInToday: checkedInToday(device.household_id),
    textScale: h.text_scale || 1,
    guardSpeaks: h.guard_speaks !== 0, // Call Guard tells a scam caller off (family's choice)
    partner: partnerBadge(device.household_id),
    warning: latestWarning(h.org_id), // a partner's spoken warning the phone may not have heard yet
    latestReply: latestReply(device.household_id), // a family reply the phone may have missed while offline
  };
}

/** The family's newest reply (last 2 hours): spoken on the phone if it missed it live. */
function latestReply(householdId, t = now()) {
  const r = getDb()
    .prepare(
      `SELECT r.id, r.text, r.created_at, m.name FROM replies r LEFT JOIN members m ON m.id = r.member_id
        WHERE r.household_id = ? AND r.created_at > ? ORDER BY r.created_at DESC, r.rowid DESC LIMIT 1`,
    )
    .get(householdId, t - 2 * 3600000);
  return r ? { id: r.id, text: r.text, by: r.name || 'Family', createdAt: r.created_at } : null;
}

/** "Protected by <partner>": name and kind only (and, for the family, their share choice). */
function partnerBadge(householdId, withShare = false) {
  const o = householdOrg(householdId);
  if (!o) return null;
  return withShare ? { name: o.name, kind: o.kind, share: o.share } : { name: o.name, kind: o.kind };
}

const publicAlert = (a, replies = []) => ({
  id: a.id,
  createdAt: a.created_at,
  risk: a.risk,
  scamType: a.scam_type,
  reason: a.reason,
  summary: a.summary,
  transcript: a.transcript,
  language: a.language,
  status: a.status,
  live: a.source === 'guard', // heard by Call Guard while the call was still on
  moneyAtRisk: a.urgent === 1, // the elder said a code, PIN or app had already gone to the caller
  helpline: a.source === 'ivr', // the elder called the (simulated) phone helpline
  replies: replies.map((r) => ({ id: r.id, text: r.text, by: r.name, createdAt: r.created_at })),
});

/** Everything the Family app's dashboard shows, for one member. */
export function familyState(member) {
  const db = getDb();
  const h = db.prepare('SELECT * FROM households WHERE id = ?').get(member.household_id);
  const members = db
    .prepare('SELECT id, name, relation, phone, created_at FROM members WHERE household_id = ? ORDER BY created_at')
    .all(h.id);
  const pushOn = db.prepare('SELECT COUNT(*) AS n FROM push_subs WHERE member_id = ?').get(member.id).n > 0;
  const devices = db
    .prepare('SELECT id, label, created_at, last_seen FROM devices WHERE household_id = ? ORDER BY created_at')
    .all(h.id);
  const alerts = db.prepare('SELECT * FROM alerts WHERE household_id = ? ORDER BY created_at DESC LIMIT 50').all(h.id);
  const weekAgo = now() - 7 * 86400000;
  // Counts only: the elder's checks are private unless they choose to alert family.
  const checks = db
    .prepare("SELECT risk, COUNT(*) AS n FROM events WHERE household_id = ? AND type = 'check' AND created_at > ? GROUP BY risk")
    .all(h.id, weekAgo);
  const lastCheck = db
    .prepare("SELECT MAX(created_at) AS t FROM events WHERE household_id = ? AND type = 'check'")
    .get(h.id).t;
  const voice = db.prepare('SELECT member_id, created_at FROM voices WHERE household_id = ?').get(h.id);
  return {
    me: { id: member.id, name: member.name, phone: member.phone, pushOn, demo: member.relation === 'demo' },
    household: {
      elderName: h.elder_name,
      elderLang: h.elder_lang,
      elderLangName: LANGS[h.elder_lang].name,
      voiceMode: h.voice_mode,
      checkinBy: h.checkin_by,
      elderPhone: h.elder_phone,
      textScale: h.text_scale || 1,
      guardSpeaks: h.guard_speaks !== 0,
      partner: partnerBadge(h.id, true),
    },
    checkins: recentCheckins(h.id, 7),
    checkedInToday: checkedInToday(h.id),
    members: members.map((m) => ({ id: m.id, name: m.name, relation: m.relation, joinedAt: m.created_at })),
    devices: devices.map((d) => ({ id: d.id, label: d.label, pairedAt: d.created_at, lastSeen: d.last_seen })),
    alerts: alerts.map((a) => publicAlert(a)),
    week: {
      checks: checks.reduce((n, c) => n + c.n, 0),
      byRisk: Object.fromEntries(checks.map((c) => [c.risk || 'unknown', c.n])),
      lastCheck: lastCheck || null,
    },
    voice: voice ? { by: members.find((m) => m.id === voice.member_id)?.name || '', at: voice.created_at } : null,
  };
}

// ---------- Alerts and replies ---------------------------------------------------

/** The elder said "yes, tell my family": store the alert (with their words). */
export function recordAlert(device, body, channel = null) {
  const v = body?.verdict || {};
  const risk = ['scam', 'suspicious', 'safe'].includes(v.risk) ? v.risk : 'suspicious';
  const id = newId('al');
  getDb()
    .prepare(
      `INSERT INTO alerts (id, household_id, device_id, created_at, risk, scam_type, reason, summary, transcript, language, source, urgent)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      device.household_id,
      device.id,
      now(),
      risk,
      str(v.scam_type, 40),
      str(v.reason, 400),
      str(v.summary, 600),
      str(body?.transcript, 2000),
      isLang(body?.language) ? body.language : '',
      body?.live === true ? 'guard' : channel === 'ivr' ? 'ivr' : null,
      body?.moneyAtRisk === true ? 1 : 0,
    );
  return getAlert(device.household_id, id);
}

export function getAlert(householdId, alertId) {
  const db = getDb();
  const a = db.prepare('SELECT * FROM alerts WHERE id = ? AND household_id = ?').get(str(alertId, 40), householdId);
  if (!a) throw new HttpError(404, 'alert_not_found');
  const replies = db
    .prepare(
      'SELECT r.*, m.name FROM replies r LEFT JOIN members m ON m.id = r.member_id WHERE r.alert_id = ? ORDER BY r.created_at',
    )
    .all(a.id);
  return publicAlert(a, replies);
}

export function markAlert(member, alertId, status) {
  if (!['seen', 'resolved'].includes(status)) throw new HttpError(400, 'bad_status');
  const db = getDb();
  getAlert(member.household_id, alertId); // 404 if not theirs
  db.prepare('UPDATE alerts SET status = ?, seen_at = COALESCE(seen_at, ?) WHERE id = ? AND status != ?').run(
    status,
    now(),
    alertId,
    'resolved',
  );
  return getAlert(member.household_id, alertId);
}

/** A family member's reply, shown and spoken on the elder's phone. */
export function addReply(member, alertId, body) {
  const text = str(body?.text, 200);
  if (!text) throw new HttpError(400, 'text_required');
  if (alertId) getAlert(member.household_id, alertId);
  const id = newId('rep');
  getDb()
    .prepare('INSERT INTO replies (id, alert_id, household_id, member_id, text, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, alertId || null, member.household_id, member.id, text, now());
  if (alertId) markAlert(member, alertId, 'seen');
  return { id, text, by: member.name, createdAt: now(), alertId: alertId || null };
}

// ---------- Trusted voice (recorded by family, played on the elder's phone) -----

const VOICE_TYPES = ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav'];
export const MAX_VOICE_BYTES = 1.5 * 1024 * 1024;

export function saveVoice(member, raw, contentType) {
  const mime = VOICE_TYPES.find((t) => String(contentType || '').startsWith(t));
  if (!mime) throw new HttpError(415, 'unsupported_audio');
  if (!raw?.length || raw.length < 1000) throw new HttpError(400, 'audio_too_short');
  getDb()
    .prepare(
      `INSERT INTO voices (household_id, member_id, mime, data, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(household_id) DO UPDATE SET member_id = excluded.member_id, mime = excluded.mime, data = excluded.data, created_at = excluded.created_at`,
    )
    .run(member.household_id, member.id, mime, raw, now());
  return { ok: true };
}

export function getVoice(householdId) {
  const v = getDb().prepare('SELECT mime, data FROM voices WHERE household_id = ?').get(householdId);
  if (!v) throw new HttpError(404, 'no_voice');
  return { audio: Buffer.from(v.data), type: v.mime };
}

export function deleteVoice(member) {
  getDb().prepare('DELETE FROM voices WHERE household_id = ?').run(member.household_id);
  return { ok: true };
}

// ---------- Anonymous impact metrics --------------------------------------------

/** One check finished. No words, only the verdict, language and timing. */
export function recordCheck(device, body) {
  const ev = {
    at: now(),
    risk: ['scam', 'suspicious', 'safe'].includes(body?.risk) ? body.risk : null,
    scamType: SCAM_TYPES.includes(body?.scamType) ? body.scamType : null,
    language: isLang(body?.language) ? body.language : null,
    live: body?.source === 'guard', // Call Guard: caught while the call was still on
    helpline: body?.source === 'ivr', // the phone helpline (simulator)
  };
  getDb()
    .prepare(
      'INSERT INTO events (household_id, type, created_at, risk, language, source, latency_ms, scam_type) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run(
      device?.household_id || null,
      'check',
      ev.at,
      ev.risk,
      ev.language,
      str(body?.source, 20) || null,
      Number.isFinite(body?.latencyMs) ? Math.max(0, Math.min(600000, Math.round(body.latencyMs))) : null,
      ev.scamType,
    );
  publishToOrg(device?.household_id, 'check', ev);
  return { ok: true };
}

/**
 * Golden hour: after a scam verdict the elder said a code, PIN, bank details or an
 * app had already gone to the caller. Anonymous, like recordCheck: the kind of
 * scam only, for the partner's "money at risk" count. Never the words.
 */
export function recordAtRisk(device, body) {
  const ev = {
    at: now(),
    scamType: SCAM_TYPES.includes(body?.scamType) ? body.scamType : null,
    language: isLang(body?.language) ? body.language : null,
    live: body?.source === 'guard',
    helpline: body?.source === 'ivr',
  };
  getDb()
    .prepare("INSERT INTO events (household_id, type, created_at, risk, language, source, scam_type) VALUES (?, 'at_risk', ?, 'scam', ?, ?, ?)")
    .run(device?.household_id || null, ev.at, ev.language, str(body?.source, 20) || null, ev.scamType);
  publishToOrg(device?.household_id, 'atRisk', ev);
  return { ok: true };
}

export function logEvent(type, householdId = null) {
  getDb().prepare('INSERT INTO events (household_id, type, created_at) VALUES (?, ?, ?)').run(householdId, type, now());
}

const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

/** Anonymous totals across every real household (demo households excluded), for the impact page. */
export function impactStats() {
  const db = getDb();
  const count = (sql, ...p) => db.prepare(sql).get(...p).n;
  // Demo data never counts: demo families, and every household of a demo partner.
  const DEMO_HH =
    "SELECT household_id FROM members WHERE relation = 'demo' UNION SELECT id FROM households WHERE org_id IN (SELECT id FROM orgs WHERE demo = 1)";
  // Only checks from phones paired with a real family: an anonymous request can't inflate the totals.
  const real = (col) => `${col} IS NOT NULL AND ${col} NOT IN (${DEMO_HH})`;
  const REAL = real('household_id');
  const checks = db.prepare(`SELECT risk, language, source, latency_ms FROM events WHERE type = 'check' AND ${REAL}`).all();
  const byRisk = {};
  const byLanguage = {};
  for (const c of checks) {
    byRisk[c.risk || 'unknown'] = (byRisk[c.risk || 'unknown'] || 0) + 1;
    if (c.language) byLanguage[c.language] = (byLanguage[c.language] || 0) + 1;
  }
  const alerts = db
    .prepare(`SELECT a.created_at, MIN(r.created_at) AS first_reply FROM alerts a LEFT JOIN replies r ON r.alert_id = a.id WHERE ${real('a.household_id')} GROUP BY a.id`)
    .all();
  const replyMinutes = alerts.filter((a) => a.first_reply).map((a) => (a.first_reply - a.created_at) / 60000);
  return {
    households: count(`SELECT COUNT(*) AS n FROM households WHERE id NOT IN (${DEMO_HH})`),
    familyMembers: count(`SELECT COUNT(*) AS n FROM members WHERE ${REAL}`),
    checks: checks.length,
    byRisk,
    byLanguage,
    medianVerdictSeconds: (() => {
      const m = median(checks.map((c) => c.latency_ms).filter((x) => x != null));
      return m == null ? null : Math.round(m / 100) / 10;
    })(),
    alertsSent: alerts.length,
    alertsAnswered: replyMinutes.length,
    medianReplyMinutes: replyMinutes.length ? Math.round(median(replyMinutes) * 10) / 10 : null,
    since: db.prepare(`SELECT MIN(created_at) AS t FROM events WHERE ${REAL}`).get().t,
    // Scam Number Network: how many numbers real families have flagged for everyone.
    network: db
      .prepare(`SELECT COUNT(DISTINCT hash) AS numbers, COUNT(DISTINCT household_id) AS families FROM scam_number_reports WHERE ${REAL}`)
      .get(),
    liveCatches: count(`SELECT COUNT(*) AS n FROM events WHERE type = 'check' AND source = 'guard' AND risk = 'scam' AND ${REAL}`),
  };
}
