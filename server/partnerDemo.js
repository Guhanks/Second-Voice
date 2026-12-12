// "See a demo partner": a made-up co-operative bank with 40 enrolled elders and
// 30 days of activity, so the Partner console can be explored in seconds. The
// bank and every person in it are invented. Demo data is never counted in the
// public impact numbers, and each visitor gets their own copy.
// "Digital arrest" calls rise sharply this week, so the Scam Radar has something to show.
import { getDb, hashToken, newId, newToken, now } from './db.js';
import { createOrg, newEnrollCode } from './partners.js';
import { istDayStart } from './checkin.js';
import { ensureDemoNetwork, recordReport } from './numbers.js';

const MIN = 60000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

// Small seeded random generator, so every demo looks the same (and tests are stable).
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

const ELDERS = [
  ['Kamala S.', 'ta'], ['Rangan V.', 'ta'], ['Meenakshi R.', 'ta'], ['Subbu K.', 'ta'], ['Valli N.', 'ta'], ['Gopal T.', 'ta'],
  ['Sharda Devi', 'hi'], ['Ramesh Gupta', 'hi'], ['Kusum Lata', 'hi'], ['Harish Chandra', 'hi'], ['Usha Rani', 'hi'], ['Mohan Lal', 'hi'],
  ['Venkata Rao', 'te'], ['Padma K.', 'te'], ['Satyanarayana', 'te'], ['Annapurna D.', 'te'],
  ['Shivappa H.', 'kn'], ['Girija M.', 'kn'], ['Nagaraj B.', 'kn'], ['Sarojamma', 'kn'],
  ['Thankamma P.', 'ml'], ['Kuttan Nair', 'ml'], ['Sreedevi A.', 'ml'], ['Joseph M.', 'ml'],
  ['Anima Das', 'bn'], ['Sukumar Roy', 'bn'], ['Bela Sen', 'bn'], ['Dilip Ghosh', 'bn'],
  ['Sunanda Patil', 'mr'], ['Vasant Joshi', 'mr'], ['Leela Kulkarni', 'mr'], ['Prabhakar D.', 'mr'],
  ['Hansa Ben', 'gu'], ['Navin Shah', 'gu'], ['Kokila Patel', 'gu'], ['Jayant Mehta', 'gu'],
  ['Saroj Bala', 'hi'], ['Lakshmi Amma', 'ta'], ['Ravindra K.', 'kn'], ['Asha Menon', 'ml'],
];

// Flagged calls per week, oldest week first. Digital arrest spikes this week.
const FLAGGED_PER_WEEK = {
  digital_arrest: [2, 3, 3, 11],
  fake_kyc: [8, 7, 9, 7],
  electricity_disconnection: [5, 4, 4, 3],
  otp_upi_pin: [4, 5, 4, 5],
  parcel_drugs: [3, 4, 3, 4],
  lottery_prize: [2, 2, 1, 2],
  relative_in_trouble: [1, 2, 2, 2],
  investment_or_job: [2, 1, 2, 1],
  remote_access_app: [1, 1, 1, 1],
};

// Scams where a code, PIN or app can already have gone to the caller (golden hour).
const MONEY_TYPES = new Set(['digital_arrest', 'fake_kyc', 'otp_upi_pin', 'remote_access_app', 'refund_cashback']);

// [families who reported it, scam type]
const DEMO_NUMBERS = [
  [9, 'digital_arrest'], [7, 'digital_arrest'], [6, 'fake_kyc'], [5, 'parcel_drugs'], [4, 'digital_arrest'],
  [4, 'electricity_disconnection'], [3, 'otp_upi_pin'], [3, 'lottery_prize'], [2, 'fake_kyc'], [2, 'relative_in_trouble'],
  [2, 'investment_or_job'], [1, 'remote_access_app'], [1, 'digital_arrest'], [1, 'refund_cashback'],
];

export function createDemoOrg() {
  ensureDemoNetwork();
  const db = getDb();
  const t = now();
  const rand = rng(20261213);
  const pick = (xs) => xs[Math.floor(rand() * xs.length)];
  const between = (a, b) => a + rand() * (b - a);

  const { orgId, token } = createOrg(
    { name: 'Demo Co-operative Bank', kind: 'bank', adminName: 'Meera (Senior Customer Care)' },
    { demo: true },
  );
  newEnrollCode({ org_id: orgId });

  db.exec('BEGIN');
  try {
    const today = istDayStart(t);
    const insertCheckin = db.prepare(
      'INSERT INTO checkins (id, household_id, created_at, mood, needs_help, note, language) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    const homes = ELDERS.map(([name, lang], i) => {
      const id = newId('hh');
      const hasPhone = i % 10 !== 9; // 36 of 40 have connected the elder's phone
      const share = i % 7 !== 6; // most families agreed to share safety status
      const missedToday = [3, 14, 27].includes(i);
      const needsHelp = i === 8;
      const joined = t - between(12, 29) * DAY;
      db.prepare(
        `INSERT INTO households (id, created_at, elder_name, elder_lang, checkin_by, org_id, org_share, missed_notified_on)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(id, joined, name, lang, missedToday ? '08:00' : pick(['10:00', '11:00', '11:00', '12:00']), orgId, share ? 1 : 0, '');
      db.prepare('INSERT INTO members (id, household_id, name, relation, phone, token_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
        newId('mem'),
        id,
        'Family',
        'demo',
        '',
        hashToken(newToken()),
        joined,
      );
      if (hasPhone) {
        db.prepare('INSERT INTO devices (id, household_id, token_hash, label, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?)').run(
          newId('dev'),
          id,
          hashToken(newToken()),
          'Demo phone',
          joined + HOUR,
          t - between(2, 300) * MIN,
        );
        // Daily check-ins, most mornings between 7:30 and 9:30 (India time).
        for (let d = Math.ceil((t - joined) / DAY); d >= 0; d--) {
          const at = today - d * DAY + between(7.5, 9.5) * HOUR;
          if (at <= joined || at >= t - 5 * MIN) continue;
          if (d === 0 && missedToday) continue;
          if (d > 0 && rand() < 0.12) continue; // the odd missed day
          const help = d === 0 && needsHelp;
          const mood = help ? 'unwell' : rand() < 0.8 ? 'well' : 'okay';
          insertCheckin.run(newId('ci'), id, at, mood, help ? 1 : 0, '', lang);
        }
      }
      return { id, lang, hasPhone };
    });
    const withPhone = homes.filter((h) => h.hasPhone);

    const insertCheck = db.prepare(
      "INSERT INTO events (household_id, type, created_at, risk, language, source, latency_ms, scam_type) VALUES (?, 'check', ?, ?, ?, ?, ?, ?)",
    );
    const insertAlert = db.prepare(
      `INSERT INTO alerts (id, household_id, device_id, created_at, risk, scam_type, reason, summary, transcript, language, status, seen_at)
       VALUES (?, ?, NULL, ?, ?, ?, 'Demo alert', 'Demo alert', '', ?, ?, ?)`,
    );
    const insertReply = db.prepare(
      'INSERT INTO replies (id, alert_id, household_id, member_id, text, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    );
    // Golden hour: now and then a code or an app had already gone to the caller.
    const insertAtRisk = db.prepare(
      "INSERT INTO events (household_id, type, created_at, risk, language, source, scam_type) VALUES (?, 'at_risk', ?, 'scam', ?, ?, ?)",
    );
    const markUrgent = db.prepare('UPDATE alerts SET urgent = 1 WHERE id = ?');
    const weekStart = (w) => t - (4 - w) * 7 * DAY;
    const check = (h, at, risk, type) => {
      // About a third of the scams were caught by Call Guard while the call was still on.
      const source = risk === 'scam' && rand() < 0.35 ? 'guard' : 'demo';
      insertCheck.run(h.id, at, risk, h.lang, source, Math.round(between(1900, 5200)), type);
      // No rand() here, so every other demo number stays the same as before.
      const atRisk = risk === 'scam' && MONEY_TYPES.has(type) && Math.floor(at / 1000) % 5 === 0;
      if (atRisk) insertAtRisk.run(h.id, at + 30000, h.lang, source, type);
      if (risk !== 'scam' || rand() > 0.45) return;
      // The elder said "yes, tell my family": an alert, usually answered within minutes.
      const alertId = newId('al');
      const fresh = t - at < 6 * HOUR;
      insertAlert.run(alertId, h.id, at + 20000, risk, type, h.lang, fresh ? 'new' : 'resolved', fresh ? null : at + 4 * MIN);
      if (atRisk) markUrgent.run(alertId);
      if (!fresh && rand() < 0.85) {
        const member = db.prepare('SELECT id FROM members WHERE household_id = ?').get(h.id).id;
        insertReply.run(newId('rep'), alertId, h.id, member, 'Demo reply', at + between(2, 14) * MIN);
      }
    };
    for (const [type, perWeek] of Object.entries(FLAGGED_PER_WEEK))
      perWeek.forEach((n, w) => {
        for (let i = 0; i < n; i++) {
          const at = Math.min(t - 10 * MIN, weekStart(w) + between(0, 7 * DAY));
          check(pick(withPhone), at, rand() < 0.78 ? 'scam' : 'suspicious', type);
        }
      });
    // Genuine calls the elders checked too (a bank really calling, a relative's new number...).
    for (let i = 0; i < 150; i++) check(pick(withPhone), t - between(0.1, 28) * DAY, 'safe', 'none');

    // Scam Number Network: numbers these families reported. Invented numbers that
    // start with 5, which no Indian mobile number does, so they can't match a real person.
    DEMO_NUMBERS.forEach(([families, type], i) => {
      const number = `5${String(Math.floor(rand() * 1e9)).padStart(9, '0')}`;
      const reporters = [...withPhone].sort(() => rand() - 0.5).slice(0, families);
      reporters.forEach((h, k) => recordReport({ number, householdId: h.id, scamType: type, at: t - between(0.2, 3 + i * 1.5) * DAY + k * MIN }));
    });
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return { orgId, token, demo: true };
}
