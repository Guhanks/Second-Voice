// Feature-phone helpline SIMULATOR (/ivr), for DEMO partners only.
//
// Many elders use a ₹1,000 feature phone, or won't open an app in a panic. The
// production path: a partner's toll-free number reaches a telephony provider (or
// the bank's own SIP trunk), which streams the caller's audio to the same
// /api/listen as the app, and sends keypad presses (DTMF) and the caller ID here.
//
// The simulator plays the phone line in the browser: 8 kHz telephone audio
// (audio.js telephoneLine), keypad answers, and a caller picked from the partner's
// enrolled elders in place of the caller ID. Everything after that is the real
// pipeline: the same verdict, the same anonymous check for the Scam Radar, the
// same golden-hour count, the same family alert (marked "called the helpline").
//
// Demo partners only: a real partner must never be able to send family alerts.
import { getDb } from './db.js';
import { HttpError, recordAtRisk, recordCheck } from './households.js';

function demoOrg(admin) {
  const org = getDb().prepare('SELECT id, name, demo FROM orgs WHERE id = ?').get(admin.org_id);
  if (!org?.demo) throw new HttpError(403, 'demo_only');
  return org;
}

/** The caller: one of this demo partner's households (in production, the caller ID). */
export function ivrHousehold(admin, householdId) {
  const org = demoOrg(admin);
  const h =
    typeof householdId === 'string'
      ? getDb().prepare('SELECT id, elder_name, elder_lang FROM households WHERE id = ? AND org_id = ?').get(householdId, org.id)
      : null;
  if (!h) throw new HttpError(404, 'unknown_caller');
  return { org, household: h, line: { id: null, household_id: h.id } };
}

/** Who can "call": the newest households first, so the one joined for the stage is on top. */
export function ivrCallers(admin) {
  const org = demoOrg(admin);
  const rows = getDb()
    .prepare('SELECT id, elder_name, elder_lang FROM households WHERE org_id = ? ORDER BY created_at DESC LIMIT 8')
    .all(org.id);
  return { org: org.name, callers: rows.map((h) => ({ id: h.id, name: h.elder_name, lang: h.elder_lang })) };
}

/** One call checked: anonymous, like the app's check, marked as the helpline. */
export function ivrCheck(admin, body) {
  const { line } = ivrHousehold(admin, body?.householdId);
  return recordCheck(line, {
    risk: body?.risk,
    scamType: body?.scamType,
    language: body?.language,
    latencyMs: body?.latencyMs,
    source: 'ivr',
  });
}

/** Golden hour on the helpline: "press 1 if you already gave a code". */
export function ivrAtRisk(admin, body) {
  const { line } = ivrHousehold(admin, body?.householdId);
  return recordAtRisk(line, { scamType: body?.scamType, language: body?.language, source: 'ivr' });
}
