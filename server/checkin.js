// Daily check-in: the elder says how they are; the family sees it. If there's no
// check-in by the household's time (default 11:00 IST), the family is told once
// that day, so someone living alone is never silently unwell.
import { isLang } from '../src/lib/languages.js';
import { getDb, newId, now } from './db.js';
import { HttpError, publishToOrg } from './households.js';
import { notify } from './push.js';
import { publish } from './live.js';

const IST_OFFSET = 5.5 * 3600 * 1000;
const DAY = 86400000;
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Start of today in India (IST has no daylight saving). */
export const istDayStart = (t = now()) => Math.floor((t + IST_OFFSET) / DAY) * DAY - IST_OFFSET;
export const istDate = (t = now()) => new Date(t + IST_OFFSET).toISOString().slice(0, 10);
export const istClock = (t = now()) => new Date(t + IST_OFFSET).toISOString().slice(11, 16);

export function lastCheckin(householdId) {
  return getDb().prepare('SELECT * FROM checkins WHERE household_id = ? ORDER BY created_at DESC LIMIT 1').get(householdId) || null;
}

export function recentCheckins(householdId, limit = 14) {
  return getDb()
    .prepare('SELECT id, created_at, mood, needs_help, note, language FROM checkins WHERE household_id = ? ORDER BY created_at DESC LIMIT ?')
    .all(householdId, limit)
    .map((c) => ({ id: c.id, createdAt: c.created_at, mood: c.mood, needsHelp: !!c.needs_help, note: c.note, language: c.language }));
}

export const checkedInToday = (householdId) => (lastCheckin(householdId)?.created_at || 0) >= istDayStart();

/** The elder's phone reports a check-in (after Gemini heard it, or a button tap). */
export async function recordCheckin(device, body) {
  const mood = ['well', 'okay', 'unwell', 'unclear'].includes(body?.mood) ? body.mood : 'unclear';
  const needsHelp = body?.needsHelp === true || mood === 'unwell';
  const c = {
    id: newId('ci'),
    householdId: device.household_id,
    createdAt: now(),
    mood,
    needsHelp,
    note: str(body?.note, 200),
    language: isLang(body?.language) ? body.language : '',
  };
  getDb()
    .prepare('INSERT INTO checkins (id, household_id, created_at, mood, needs_help, note, language) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(c.id, c.householdId, c.createdAt, c.mood, needsHelp ? 1 : 0, c.note, c.language);
  const elder = getDb().prepare('SELECT elder_name FROM households WHERE id = ?').get(device.household_id).elder_name;
  publish('household', device.household_id, 'checkin', c);
  publishToOrg(device.household_id, 'checkin', { at: c.createdAt, needsHelp }); // no mood words, no note
  const title = needsHelp
    ? `🆘 ${elder} may need you`
    : { well: `💚 ${elder} checked in: feeling well`, okay: `💛 ${elder} checked in`, unclear: `${elder} checked in` }[mood];
  const push = await notify({
    householdId: device.household_id,
    payload: {
      title,
      body: (c.note || 'Tap to see.') + (needsHelp ? ' Tap to call them now.' : ''),
      url: '/family',
      tag: needsHelp ? `help-${c.id}` : 'checkin',
    },
  }).catch(() => ({ sent: 0 }));
  return { ...c, notified: push.sent };
}

export function setCheckinTime(member, value) {
  if (value !== '' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new HttpError(400, 'bad_time');
  getDb().prepare('UPDATE households SET checkin_by = ? WHERE id = ?').run(value, member.household_id);
}

/**
 * Run every few minutes: households with a phone paired before today, a check-in
 * time that has passed today, no check-in today, and no notice sent yet today.
 */
export async function notifyMissedCheckins(t = now()) {
  const db = getDb();
  const today = istDate(t);
  const clock = istClock(t);
  const due = db
    .prepare(
      `SELECT h.id, h.elder_name, h.checkin_by FROM households h
       WHERE h.checkin_by != '' AND h.checkin_by <= ? AND h.missed_notified_on != ?
         AND EXISTS (SELECT 1 FROM devices d WHERE d.household_id = h.id AND d.created_at < ?)
         AND NOT EXISTS (SELECT 1 FROM checkins c WHERE c.household_id = h.id AND c.created_at >= ?)`,
    )
    // A phone paired today isn't expected to have checked in yet (e.g. paired on stage after 11:00).
    .all(clock, today, istDayStart(t), istDayStart(t));
  for (const h of due) {
    db.prepare('UPDATE households SET missed_notified_on = ? WHERE id = ?').run(today, h.id);
    await notify({
      householdId: h.id,
      payload: {
        title: `${h.elder_name} hasn't checked in today`,
        body: `No check-in by ${h.checkin_by}. Maybe give them a call?`,
        url: '/family',
        tag: `missed-${today}`,
      },
    }).catch(() => {});
    publish('household', h.id, 'missed', { date: today, by: h.checkin_by });
    publishToOrg(h.id, 'missed', { date: today });
  }
  return due.length;
}
