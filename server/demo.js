// "See a demo family": a ready-made household so judges and visitors can explore
// the Family app in seconds: a connected phone, a fresh scam alert in Appa's own
// Tamil words, older alerts with family replies, a week of check-ins and numbers.
// Each visitor gets their own copy (nobody sees anyone else's), deleted like any
// other data after the retention window. The phone in it is not a real device.
import { getDb, hashToken, newId, newToken, now } from './db.js';
import { createHousehold, orgForCode } from './households.js';
import { ensureDemoNetwork } from './numbers.js';

const MIN = 60000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/**
 * `orgCode`: opened from a demo partner's enrollment link, so the demo family joins
 * that partner. A real partner's code is ignored: demo data never counts for them.
 */
export function createDemoHousehold({ orgCode } = {}) {
  if (orgCode && orgForCode(orgCode)?.demo !== 1) orgCode = undefined;
  ensureDemoNetwork(); // so "check a number" has something to find in the demo
  const db = getDb();
  const t = now();
  const { householdId, memberId, token } = createHousehold({
    elderName: 'Appa',
    memberName: 'Priya',
    elderLang: 'ta',
    relation: 'demo',
    orgCode: orgCode || undefined,
  }, { internal: true });

  // A second family member and the elder's (pretend) phone.
  const raviId = newId('mem');
  db.prepare('INSERT INTO members (id, household_id, name, relation, phone, token_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
    raviId,
    householdId,
    'Ravi',
    'demo',
    '',
    hashToken(newToken()),
    t - 6 * DAY,
  );
  db.prepare('INSERT INTO devices (id, household_id, token_hash, label, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?)').run(
    newId('dev'),
    householdId,
    hashToken(newToken()),
    'Demo phone',
    t - 6 * DAY,
    t - 3 * MIN,
  );

  const alert = (ago, a) => {
    const id = newId('al');
    db.prepare(
      `INSERT INTO alerts (id, household_id, device_id, created_at, risk, scam_type, reason, summary, transcript, language, status, seen_at)
       VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, 'ta', ?, ?)`,
    ).run(id, householdId, t - ago, a.risk, a.type, a.reason, a.summary, a.words, a.status, a.status === 'new' ? null : t - ago + 4 * MIN);
    for (const [after, who, text] of a.replies || [])
      db.prepare('INSERT INTO replies (id, alert_id, household_id, member_id, text, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
        newId('rep'),
        id,
        householdId,
        who,
        text,
        t - ago + after,
      );
  };

  alert(25 * MIN, {
    risk: 'scam',
    type: 'parcel_drugs',
    status: 'new',
    reason: 'Caller posing as police used the drugs-in-parcel script and demanded immediate payment.',
    summary: 'A caller claiming to be police said a parcel in Appa’s name had drugs and told him to send money immediately.',
    words: 'தம்பி ஒரு போலீஸ்காரன் phone பண்ணி பேசுறான். என் பேருல வந்த parcelல drugs இருந்துச்சுன்னு சொல்றான். உடனே பணம் அனுப்ப சொல்றாரு. இது உண்மையா?',
  });
  alert(DAY + 3 * HOUR, {
    risk: 'suspicious',
    type: 'none',
    status: 'resolved',
    reason: 'Caller said they were from the bank. Nothing was asked for, but the caller could not be verified.',
    summary: 'A caller from “the bank” asked whether Appa had spent ₹12,000 at a shop yesterday. Nothing else was asked.',
    words: 'பேங்க்ல இருந்து கூப்பிட்டாங்க, நேத்து கடையில 12,000 ரூபாய் செலவு பண்ணீங்களான்னு கேட்டாங்க. வேற எதுவும் கேட்கலை.',
    replies: [[6 * MIN, memberId, 'இப்பவே உங்களுக்கு கூப்பிடுறேன்.']],
  });
  alert(4 * DAY + 5 * HOUR, {
    risk: 'scam',
    type: 'fake_kyc',
    status: 'resolved',
    reason: 'Account-block threat plus a request for the OTP: banks never ask for OTPs.',
    summary: 'A caller said Appa’s bank account would be blocked today unless he shared the OTP for KYC.',
    words: 'பேங்க் account இன்னைக்கு block ஆயிடும்னு சொல்றாங்க, KYC update பண்ண OTP சொல்ல சொல்றாங்க.',
    replies: [
      [3 * MIN, raviId, 'யாருக்கும் OTP, PIN சொல்லாதீங்க.'],
      [5 * MIN, memberId, 'கவலைப்படாதீங்க. சரிபார்த்தது ரொம்ப சரியான காரியம்.'],
    ],
  });

  // A week of check-ins (today: feeling well, a little after 9 am).
  const checkins = [
    [0.15 * DAY, 'well', 'Feeling well, went for a morning walk.'],
    [1 * DAY, 'okay', 'Knee pain since morning, but managing.'],
    [2 * DAY, 'well', 'Feeling fine, temple visit with neighbours.'],
    [3 * DAY, 'well', 'Good day.'],
    [4 * DAY, 'well', 'Fine. A scam call worried him a little.'],
    [5 * DAY, 'okay', 'A bit tired, slept badly.'],
    [6 * DAY, 'well', 'Feeling well.'],
  ];
  for (const [ago, mood, note] of checkins)
    db.prepare('INSERT INTO checkins (id, household_id, created_at, mood, needs_help, note, language) VALUES (?, ?, ?, ?, 0, ?, ?)').run(
      newId('ci'),
      householdId,
      Math.min(t - 5 * MIN, t - ago),
      mood,
      note,
      'ta',
    );

  // The week's anonymous check counts for the dashboard.
  const checks = [
    [25 * MIN, 'scam', 3400, 'parcel_drugs'],
    [DAY + 3 * HOUR, 'suspicious', 2900, 'none'],
    [2 * DAY, 'safe', 2100, 'none'],
    [4 * DAY + 5 * HOUR, 'scam', 3800, 'fake_kyc'],
    [5 * DAY, 'safe', 2500, 'none'],
  ];
  for (const [ago, risk, ms, type] of checks)
    db.prepare(
      "INSERT INTO events (household_id, type, created_at, risk, language, source, latency_ms, scam_type) VALUES (?, 'check', ?, ?, 'ta', 'demo', ?, ?)",
    ).run(householdId, t - ago, risk, ms, type);

  return { householdId, memberId, token, demo: true };
}
