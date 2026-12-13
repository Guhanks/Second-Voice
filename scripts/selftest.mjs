// npm test: checks that need no keys and no browser.
// Language detection, spoken yes/no, the offline keyword check, the alert text,
// and the two server handlers' no-key behaviour.
import { readFileSync } from 'node:fs';
import { detectLanguage } from '../src/lib/languages.js';
import { parseYesNo } from '../src/lib/yesno.js';
import { keywordCheck } from '../src/lib/keywords.js';
import { buildAlertText } from '../src/lib/alertText.js';
import { t } from '../src/lib/i18n.js';
import { analyze, applyAuthorityFloor } from '../server/analyze.js';
import { alert } from '../server/alert.js';
import { tts } from '../server/tts.js';
import { listen, isWav } from '../server/listen.js';
import { routeApi } from '../server/router.js';
import { concat, createVad, downsample, encodeWav, rms } from '../src/lib/audio.js';
import { transcribe } from '../server/transcribe.js';
import { replies, replyAudio } from '../server/replies.js';
import { summarise } from '../src/lib/history.js';
import { SCAMS } from '../src/lib/scams.js';
import { runCallGuard } from '../src/lib/callGuard.js';
import { LANG_CODES } from '../src/lib/languages.js';
import { retryDelayMs } from '../server/gemini.js';
import { heardWakeWord, heardStopPhrase } from '../src/lib/wakeWord.js';
import { withoutAssistantWords } from '../server/setupFill.js';
import { setupFill, readByRules, checkAnswer, normalizePhone, saidDigits } from '../server/setupFill.js';

let passed = 0;
let failed = 0;
function check(name, got, want) {
  if (got === want) passed++;
  else {
    failed++;
    console.log(`FAIL  ${name}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
  }
}

const cases = JSON.parse(readFileSync(new URL('../eval/cases.json', import.meta.url), 'utf8'));

// Language detection (the core cases, and the 34-case suite across all 13 languages)
for (const c of cases) check(`detect ${c.id}`, detectLanguage(c.transcript, 'en'), c.lang);
const suite = JSON.parse(readFileSync(new URL('../eval/suite.json', import.meta.url), 'utf8'));
check('suite covers all 13 languages', new Set([...cases, ...suite].map((c) => c.lang)).size, 13);
check('language detected for every suite case', suite.filter((c) => detectLanguage(c.transcript, 'en') !== c.lang).map((c) => c.id).join(), '');
check('latin text keeps the locked language', detectLanguage('police called about parcel', 'ta'), 'ta');
check('urdu', detectLanguage('کیا فون کرنے والے نے پیسے مانگے', 'hi'), 'ur');
check('assamese', detectLanguage('ফোন কৰা মানুহজনে টকা বিচাৰিছিল', 'bn'), 'as');
check('punjabi', detectLanguage('ਪੁਲਿਸ ਨੇ ਫ਼ੋਨ ਕੀਤਾ', 'en'), 'pa');

// Spoken yes / no
for (const [said, want] of [
  ['yes', 'yes'], ['ஆமா', 'yes'], ['இல்லை', 'no'], ["don't tell her", 'no'], ['हाँ जी', 'yes'], ['नहीं', 'no'],
  ['হয়', 'yes'], ['নহয়', 'no'], ['ok sari', 'yes'], ['ہاں', 'yes'], ['ਹਾਂਜੀ', 'yes'], ['ନା', 'no'], ['hmm what', null],
  // consent safety: ordinary speech that merely contains a yes word is NOT a yes
  ['क्या हो गया?', null], ['जी?', null], ['okay wait', null], ['बताओ मत', 'no'], ['tell her', 'yes'],
  // a pleading yes ends with a softening "na" (Hindi, Marathi, Urdu, Hinglish); yes-then-no is asked again
  ['हाँ, बता दो ना', 'yes'], ['हो, सांगा ना', 'yes'], ['haan bata do na', 'yes'], ['ہاں، بتا دیں نا', 'yes'], ['जी हाँ', 'yes'],
  ['हाँ, मत बताओ', null], ['হ্যাঁ, বলবেন না', null], ['मत बताओ ना', 'no'],
  ['हो', 'yes'], ['हाँ जी बता दीजिए', 'yes'], ['ஓகே', 'yes'], ['नो', 'no'],
]) check(`yes/no "${said}"`, parseYesNo(said), want);

// Offline keyword check: every scam >= 3, every legitimate call < 3
for (const c of cases) {
  const { score } = keywordCheck(c.transcript);
  check(`offline check ${c.id}`, c.id.startsWith('scam') ? score >= 3 : score < 3, true);
}

// Strings and alert text
check('name in spoken question', t('ta', 'askTell', { name: 'Priya' }), 'Priya-கிட்ட சொல்லட்டுமா?');
check('unknown language falls back to English', t('xx', 'greet'), t('en', 'greet'));
check('alert has call to action', buildAlertText({ risk: 'scam' }).includes('Please call them now.'), true);
check('alert invites a voice reply', buildAlertText({ risk: 'scam', elderName: 'Appa' }).includes('play it to Appa'), true);

// Family dashboard numbers
const hist = [
  { at: Date.now(), risk: 'scam', scamType: 'digital_arrest', alerted: true },
  { at: Date.now(), risk: 'scam', scamType: 'digital_arrest' },
  { at: Date.now() - 40 * 864e5, risk: 'suspicious', scamType: 'fake_kyc' },
  { at: Date.now(), risk: 'safe', scamType: 'none' },
];
const hs = summarise(hist);
check('history total', hs.total, 4);
check('history scams', hs.scams, 2);
check('history alerted', hs.alerted, 1);
check('history last 30 days', hs.month, 3);
check('history top type', hs.byType[0].join(':'), 'digital_arrest:2');
check('history ignores safe in types', hs.byType.length, 2);

// Scam guide: every card can be read aloud in English, Hindi and Tamil
for (const sc of SCAMS) check(`guide ${sc.id} has en/hi/ta`, ['en', 'hi', 'ta'].every((l) => sc.say[l]?.length > 10), true);

// A claimed bank / police caller is never "safe"; an ordinary call stays safe
const safe = { risk: 'safe', reason: 'r', spoken_reply: 'x', reply_language: 'ta' };
check('bank caller raised to suspicious', applyAuthorityFloor(safe, 'Someone from my bank called').risk, 'suspicious');
check('tamil police caller raised', applyAuthorityFloor(safe, 'போலீஸ் phone பண்ணாங்க').risk, 'suspicious');
check('raised reply is gentle and in their language', applyAuthorityFloor(safe, 'bank called').spoken_reply, t('ta', 'authUnsure'));
check('the raise is recorded for "How Second Voice decided"', applyAuthorityFloor(safe, 'bank called').rules.join(), 'authority');
{
  const { traceLines } = await import('../src/lib/trace.js');
  const lines = traceLines({ source: 'voice', model: 'gemini-3.6-flash', tokens: { in: 1550, out: 149 }, asked: 2, rules: ['authority'], latencyMs: 2140 });
  check('explanation: engine, time, models asked, rule and cost', [
    lines.some((l) => l.includes('gemini-3.6-flash')),
    lines.some((l) => l.includes('2.1 s')),
    lines.some((l) => l.startsWith('2 AI models')),
    lines.some((l) => l.includes('never rated "safe"')),
    lines.some((l) => l.includes('₹0.31')),
  ].join(), 'true,true,true,true,true');
  check('explanation for the offline check says so', traceLines({ source: 'offline' })[0].startsWith('Offline keyword check'), true);
}
check('every language has the gentle line', ['en','hi','ta','te','kn','ml','bn','mr','gu','pa','or','as','ur'].every((l) => t(l, 'authUnsure') !== t('en', 'authUnsure') || l === 'en'), true);
check('clinic call stays safe', applyAuthorityFloor(safe, 'clinic called about my appointment').risk, 'safe');

// ---- Audio pipeline (recorder helpers) ----
const tone = (n, amp, rate = 48000, hz = 220) => Float32Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / rate));
check('rms of silence is 0', rms(new Float32Array(100)), 0);
check('rms of a 0.5 sine is ~0.354', Math.abs(rms(tone(48000, 0.5)) - 0.3536) < 0.01, true);
check('48 kHz -> 16 kHz keeps duration', downsample(tone(48000, 0.5), 48000, 16000).length, 16000);
check('concat joins chunks', concat([new Float32Array(3), new Float32Array(5)]).length, 8);
const wav = Buffer.from(encodeWav(new Float32Array(16000), 16000));
check('WAV header is RIFF/WAVE', isWav(wav), true);
check('WAV is 16 kHz', wav.readUInt32LE(24), 16000);
check('WAV is mono 16-bit', `${wav.readUInt16LE(22)}/${wav.readUInt16LE(34)}`, '1/16');
check('WAV size = header + 2 bytes/sample', wav.length, 44 + 32000);
check('random bytes are not a WAV', isWav(Buffer.from('hello world, definitely not audio at all......')), false);

// Voice-activity detection: frames of ~128 ms (2048 samples at 16 kHz)
function runVad(levels, opts) {
  const vad = createVad(opts);
  const events = [];
  levels.forEach((lv, i) => {
    const ev = vad.push(lv, i * 128);
    if (ev) events.push(`${ev}@${i * 128}`);
  });
  return events;
}
const quiet = (n) => Array(n).fill(0.003);
const loud = (n) => Array(n).fill(0.08);
// speech confirmed after 2 loud frames (~256 ms); ends 3 s after the last loud frame (t=3712)
check('VAD: speech then 3 s quiet ends ok', runVad([...quiet(10), ...loud(20), ...quiet(30)]).join(' '), 'speech@1408 end:ok@6784');
check('VAD: long mid-sentence pause (2 s) does not cut them off',
  runVad([...quiet(5), ...loud(10), ...quiet(15), ...loud(10), ...quiet(30)]).filter((e) => e.startsWith('end')).join(), 'end:ok@8064');
check('VAD: 20 s of nothing -> nospeech', runVad(quiet(200)).join(), 'end:nospeech@20096');
check('VAD: steady fan noise is learned as background',
  runVad([...Array(20).fill(0.01), ...Array(150).fill(0.011)]).join(), 'end:nospeech@20096');
check('VAD: a cough (1 frame) is not speech', runVad([...quiet(5), 0.2, ...quiet(170)]).join(), 'end:nospeech@20096');
check('VAD: endless talking stops at the hard cap', runVad(loud(600), { maxTotalMs: 60000 }).slice(-1)[0], 'end:ok@60032');

// /api/listen input validation (no network needed)
check('listen rejects missing audio', (await listen({ audio: undefined, params: {} })).body.error, 'missing_audio');
check('listen rejects non-WAV bytes', (await listen({ audio: Buffer.alloc(5000, 1), params: {} })).body.error, 'missing_audio');
check('listen rejects a tiny clip', (await listen({ audio: Buffer.from(encodeWav(new Float32Array(100))), params: {} })).body.error, 'audio_too_short');
check('listen route needs POST', (await routeApi('GET', '/api/listen', {})).status, 405);

// ---- Households, pairing, alerts, replies, check-ins (in-memory database) ----
const { resetDbForTests } = await import('../server/db.js');
const { notifyMissedCheckins, istDayStart } = await import('../server/checkin.js');
resetDbForTests();
const api = (method, path, { body, token, query, ip } = {}) =>
  routeApi(method, path, {
    body,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    query: new URLSearchParams(query || {}),
    ip: ip || '1.2.3.4',
  });

const hh = await api('POST', '/api/family/household', { body: { elderName: 'Appa', memberName: 'Priya', elderLang: 'ta', phone: '+91 98765 43210' } });
check('family creates a household', hh.status, 201);
const fam = hh.body.token;
check('state needs sign-in', (await api('GET', '/api/family/state')).status, 401);
check('bad token rejected', (await api('GET', '/api/family/state', { token: 'nope' })).status, 401);
let st = (await api('GET', '/api/family/state', { token: fam })).body;
check('state shows the elder and language', `${st.household.elderName}/${st.household.elderLang}`, 'Appa/ta');
check('no phone paired yet', st.devices.length, 0);

const pc = (await api('POST', '/api/family/pair-code', { token: fam })).body;
check('pair code is 6 easy characters', /^[2-9A-HJ-NP-Z]{6}$/.test(pc.code), true);
const paired = await api('POST', '/api/device/pair', { body: { code: pc.code.toLowerCase(), label: 'Appa phone' } });
check('elder phone pairs with the code (any case)', paired.status, 200);
const dev = paired.body.token;
check('pair code is single use', (await api('POST', '/api/device/pair', { body: { code: pc.code } })).status, 404);
const prof = (await api('GET', '/api/device/profile', { token: dev })).body;
check('elder phone knows its family', prof.family.map((f) => f.name).join(), 'Priya');
check('elder phone knows its language', prof.elderLang, 'ta');
check('a family token is not an elder token', (await api('GET', '/api/device/profile', { token: fam })).status, 401);

const sent = await api('POST', '/api/alert', {
  token: dev,
  body: { verdict: { risk: 'scam', scam_type: 'parcel_drugs', reason: 'Fake police', summary: 'Caller posing as police asked for money.' }, transcript: 'போலீஸ் ₹50,000 அனுப்ப சொல்றாரு', language: 'ta' },
});
check('alert is stored even when no family phone is reachable', sent.body.results.stored, true);
check('...and says honestly it was not delivered', `${sent.status}/${sent.body.error}`, '202/no_family_device');
st = (await api('GET', '/api/family/state', { token: fam })).body;
check('family sees the alert', st.alerts[0]?.summary, 'Caller posing as police asked for money.');
const alertId = st.alerts[0].id;

const rep = await api('POST', `/api/family/alerts/${alertId}/reply`, { token: fam, body: { text: "I'm calling you now" } });
check('family replies', rep.body.text, "I'm calling you now");
check('reply marks the alert seen', (await api('GET', `/api/family/alerts/${alertId}`, { token: fam })).body.status, 'seen');
const report = (await api('GET', `/api/family/alerts/${alertId}/report`, { token: fam })).body;
check('report draft names the scam type', report.text.includes('Fake courier / parcel with drugs scam'), true);
check('report draft finds the amount', report.text.includes('₹50,000'), true);
check('report points to 1930', report.helpline, '1930');
check('alert can be resolved', (await api('POST', `/api/family/alerts/${alertId}/resolved`, { token: fam })).body.status, 'resolved');

// another household must never see this one
const other = (await api('POST', '/api/family/household', { body: { elderName: 'Amma', memberName: 'Ravi', elderLang: 'hi' } })).body.token;
check("other family can't read this alert", (await api('GET', `/api/family/alerts/${alertId}`, { token: other })).status, 404);
check("other family can't reply to it", (await api('POST', `/api/family/alerts/${alertId}/reply`, { token: other, body: { text: 'x' } })).status, 404);
check("other family sees no alerts", (await api('GET', '/api/family/state', { token: other })).body.alerts.length, 0);

// invites
const inv = (await api('POST', '/api/family/invite', { token: fam })).body;
const ravi = await api('POST', '/api/family/join', { body: { code: inv.code, name: 'Ravi' } });
check('a second family member joins by invite', ravi.status, 200);
check('both members listed', (await api('GET', '/api/family/state', { token: fam })).body.members.length, 2);

// daily check-in
const ci = await api('POST', '/api/device/checkin', { token: dev, body: { mood: 'unwell', note: 'Knee pain since morning', language: 'ta' } });
check('check-in stored; unwell means needs help', `${ci.body.mood}/${ci.body.needsHelp}`, 'unwell/true');
st = (await api('GET', '/api/family/state', { token: fam })).body;
check('family sees today’s check-in', `${st.checkedInToday}/${st.checkins[0].note}`, 'true/Knee pain since morning');
check('anonymous check counted', (await api('POST', '/api/device/check', { body: { risk: 'scam', language: 'ta', latencyMs: 3400 } })).status, 200);
// missed check-in: the second household has a phone but no check-in; it's 11:30 IST
const pc2 = (await api('POST', '/api/family/pair-code', { token: other })).body;
await api('POST', '/api/device/pair', { body: { code: pc2.code } });
const elevenThirty = istDayStart() + (11 * 60 + 30) * 60000;
check('a phone paired today is not "missed" (e.g. paired on stage after 11:00)', await notifyMissedCheckins(elevenThirty), 0);
(await import('../server/db.js')).getDb().prepare('UPDATE devices SET created_at = created_at - 86400000').run(); // paired yesterday
check('missed check-in noticed after 11:00 (only the household without one)', await notifyMissedCheckins(elevenThirty), 1);
check('...and only once a day', await notifyMissedCheckins(elevenThirty + 600000), 0);
check('nothing is "missed" before 11:00', await notifyMissedCheckins(istDayStart() + 10 * 3600000), 0);
check('check-in time can be changed', (await api('PATCH', '/api/family/household', { token: fam, body: { checkinBy: '09:30' } })).status, 200);
check('bad check-in time rejected', (await api('PATCH', '/api/family/household', { token: fam, body: { checkinBy: '25:99' } })).status, 400);

// demo family: a full household for judges, never counted in the public impact numbers
const before = (await api('GET', '/api/impact')).body;
const demo = await api('POST', '/api/family/demo', { body: {} });
check('demo family created', demo.status, 201);
const ds = (await api('GET', '/api/family/state', { token: demo.body.token })).body;
check('demo has a fresh scam alert in Tamil', `${ds.alerts[0].risk}/${ds.alerts[0].status}/${/[஀-௿]/.test(ds.alerts[0].transcript)}`, 'scam/new/true');
check('demo has a week of check-ins and a connected phone', `${ds.checkins.length}/${ds.devices.length}/${ds.members.length}`, '7/1/2');
check('demo is marked as demo', ds.me.demo, true);
const after = (await api('GET', '/api/impact')).body;
check('demo does not inflate impact numbers', `${after.households}/${after.checks}/${after.alertsSent}`, `${before.households}/${before.checks}/${before.alertsSent}`);
check('text size can be set for the elder phone', (await api('PATCH', '/api/family/household', { token: fam, body: { textScale: 1.3 } })).status, 200);
check('elder phone gets the text size', (await api('GET', '/api/device/profile', { token: dev })).body.textScale, 1.3);

check('impact counts are anonymous totals', JSON.stringify(Object.keys((await api('GET', '/api/impact')).body).sort()),
  JSON.stringify(['alertsAnswered', 'alertsSent', 'byLanguage', 'byRisk', 'checks', 'familyMembers', 'households', 'liveCatches', 'medianReplyMinutes', 'medianVerdictSeconds', 'network', 'since']));
// ---- Partner console: a bank / care home enrolls many elders, sees counts, never words ----
{
  const { listenTo } = await import('../server/live.js');
  const P = '5.6.7.8'; // partner tests use their own sign-up rate-limit bucket
  const impactBefore = (await api('GET', '/api/impact')).body;
  check('partner needs a valid kind', (await api('POST', '/api/partner/org', { ip: P, body: { name: 'X', adminName: 'Y', kind: 'casino' } })).status, 400);
  const org = await api('POST', '/api/partner/org', { ip: P, body: { name: 'Sunrise Care Home', adminName: 'Asha', kind: 'care' } });
  check('partner signs up', org.status, 201);
  const pt = org.body.token;
  check('partner console needs sign-in', (await api('GET', '/api/partner/overview')).status, 401);
  check('a family token is not a partner token', (await api('GET', '/api/partner/overview', { token: fam })).status, 401);
  const enroll = (await api('GET', '/api/partner/enroll', { token: pt })).body;
  check('enrollment code is 8 easy characters', /^[2-9A-HJ-NP-Z]{8}$/.test(enroll.code), true);
  check('enrollment link opens the Family app', enroll.path, `/family?org=${enroll.code}`);
  check('the same link is shown again', (await api('GET', '/api/partner/enroll', { token: pt })).body.code, enroll.code);
  check('families see who is protecting them', (await api('GET', `/api/partner/code/${enroll.code.toLowerCase()}`)).body.name, 'Sunrise Care Home');
  check('unknown partner code', (await api('GET', '/api/partner/code/ZZZZZZZZ')).status, 404);
  check('household with a bad partner code is refused', (await api('POST', '/api/family/household', { ip: P, body: { elderName: 'A', memberName: 'B', orgCode: 'ZZZZZZZZ' } })).status, 404);

  const h1 = (await api('POST', '/api/family/household', { ip: P, body: { elderName: 'Kamala', memberName: 'Sita', elderLang: 'ta', phone: '+91 90000 11111', orgCode: enroll.code } })).body;
  const h2 = (await api('POST', '/api/family/household', { ip: P, body: { elderName: 'Mohan', memberName: 'Raj', elderLang: 'hi', orgCode: enroll.code, orgShare: false } })).body;
  const s1 = (await api('GET', '/api/family/state', { token: h1.token })).body;
  check('family sees "protected by" and its share choice', `${s1.household.partner?.name}/${s1.household.partner?.share}`, 'Sunrise Care Home/true');
  check('family can opt out of sharing', (await api('GET', '/api/family/state', { token: h2.token })).body.household.partner.share, false);
  const code1 = (await api('POST', '/api/family/pair-code', { token: h1.token })).body.code;
  const dev1 = (await api('POST', '/api/device/pair', { ip: P, body: { code: code1 } })).body.token;
  check('elder phone shows the partner badge', (await api('GET', '/api/device/profile', { token: dev1 })).body.partner?.name, 'Sunrise Care Home');

  const heard = [];
  const stop = listenTo('org', org.body.orgId, (event, data) => heard.push(`${event}:${data.scamType || data.risk || ''}`));
  await api('POST', '/api/device/check', { token: dev1, body: { risk: 'scam', scamType: 'digital_arrest', language: 'ta', latencyMs: 3000 } });
  await api('POST', '/api/device/check', { token: dev1, body: { risk: 'safe', scamType: 'not_a_type', language: 'ta', latencyMs: 2000 } });
  await api('POST', '/api/alert', { token: dev1, body: { verdict: { risk: 'scam', scam_type: 'digital_arrest', summary: 'SECRET-SUMMARY told to send money' }, transcript: 'SECRET-WORDS police video call', language: 'ta' } });
  await api('POST', '/api/device/checkin', { token: dev1, body: { mood: 'unwell', note: 'SECRET-NOTE knee pain', language: 'ta' } });
  stop();
  check('partner console hears checks, alerts and check-ins live', heard.join(' '), 'check:digital_arrest check:safe alert:scam checkin:');

  const ov = (await api('GET', '/api/partner/overview', { token: pt })).body;
  check('overview counts elders, phones and checks', `${ov.elders}/${ov.connected}/${ov.sharing}/${ov.checks}/${ov.byRisk.scam}/${ov.alertsSent}`, '2/1/1/2/1/1');
  check('live feed shows the scam type', ov.recent.map((r) => r.scamType).join(), ',digital_arrest');
  const rd = (await api('GET', '/api/partner/radar', { token: pt })).body;
  check('radar counts flagged calls by type', `${rd.flagged}/${rd.types[0].type}/${rd.types[0].thisWeek}`, '1/digital_arrest/1');
  // A "be careful" call's type is only the AI's guess (a real LIC reminder came back as "fake KYC"):
  // it is still counted as flagged, but never as that scam type.
  await api('POST', '/api/device/check', { token: dev1, body: { risk: 'suspicious', scamType: 'fake_kyc', language: 'ta', latencyMs: 2500 } });
  const rd2 = (await api('GET', '/api/partner/radar', { token: pt })).body;
  check('a "be careful" call is flagged but not counted as its guessed scam type',
    `${rd2.flagged}/${rd2.types.some((x) => x.type === 'fake_kyc')}/${rd2.types.find((x) => x.type === 'unclear')?.total}`, '2/false/1');
  const ro = (await api('GET', '/api/partner/roster', { token: pt })).body;
  check('roster shows only families who agreed to share', `${ro.elders.length}/${ro.hidden}/${ro.elders[0].name}`, '1/1/Kamala');
  check('roster puts "needs help" first', ro.elders[0].status, 'help');
  const rp = (await api('GET', '/api/partner/report', { token: pt })).body;
  check('report has a check-in rate', rp.checkinRate > 0 && rp.checkinRate <= 1, true);
  const everything = JSON.stringify([ov, rd, ro, rp]);
  check('partner never sees call words, summaries, notes or phone numbers', /SECRET|90000 11111|Sita|knee|unwell/.test(everything), false);

  const other = (await api('POST', '/api/partner/org', { ip: P, body: { name: 'Other Bank', adminName: 'Z', kind: 'bank' } })).body.token;
  check("another partner sees none of this partner's elders", (await api('GET', '/api/partner/overview', { token: other })).body.elders, 0);

  const demoOrg = await api('POST', '/api/partner/demo', { ip: P });
  check('demo partner created', demoOrg.status, 201);
  const dov = (await api('GET', '/api/partner/overview', { token: demoOrg.body.token })).body;
  check('demo partner: 40 elders, 36 phones, marked demo', `${dov.elders}/${dov.connected}/${dov.org.demo}`, '40/36/true');
  check('demo partner has a month of checks', dov.checks > 200, true);
  const drd = (await api('GET', '/api/partner/radar', { token: demoOrg.body.token })).body;
  check('demo radar: digital arrest is rising this week', drd.types.find((x) => x.type === 'digital_arrest')?.rising, true);
  check('demo radar: KYC scams are steady, not rising', drd.types.find((x) => x.type === 'fake_kyc')?.rising, false);
  check('demo roster: shared vs hidden households', `${(await api('GET', '/api/partner/roster', { token: demoOrg.body.token })).body.elders.length}/5`, '35/5');
  const dEnroll = (await api('GET', '/api/partner/enroll', { token: demoOrg.body.token })).body.code;
  const linkedDemo = (await api('POST', '/api/family/demo', { ip: P, body: { orgCode: dEnroll } })).body;
  check('a demo family can join the demo partner', (await api('GET', '/api/family/state', { token: linkedDemo.token })).body.household.partner?.name, 'Demo Co-operative Bank');
  const impactAfter = (await api('GET', '/api/impact')).body;
  check('demo partner never inflates public impact numbers', impactAfter.households - impactBefore.households, 2);
}
check('push key is served (generated, no config)', ((await api('GET', '/api/push/key')).body.publicKey || '').length > 80, true);
check('unknown API path is 404', (await api('GET', '/api/nope')).status, 404);
let limited = 0;
for (let i = 0; i < 12; i++) if ((await api('POST', '/api/family/join', { body: { code: 'XXXXXXXX', name: 'x' } })).status === 429) limited++;
check('sign-up endpoints are rate limited', limited > 0, true);

// ---- Scam Number Network: one family flags a number, every family is warned ----
{
  const N = '9.9.9.9';
  const fresh = async (elderName) =>
    (await api('POST', '/api/family/household', { ip: N, body: { elderName, memberName: 'Kin', elderLang: 'hi' } })).body.token;
  const [a, b, c] = [await fresh('Nani'), await fresh('Dadi'), await fresh('Ajji')];
  const before = (await api('GET', '/api/impact')).body.network;
  check('number check needs sign-in', (await api('GET', '/api/family/numbers/check', { query: { n: '9812345678' } })).status, 401);
  check('a non-number is refused', (await api('POST', '/api/family/numbers', { token: a, ip: N, body: { number: '12' } })).status, 400);
  const unknown = (await api('GET', '/api/family/numbers/check', { token: b, query: { n: '+91 98123 45678' } })).body;
  check('an unreported number: no reports, masked', `${unknown.reported}/${unknown.masked}`, 'false/+91 98XXX XX678');
  const r1 = (await api('POST', '/api/family/numbers', { token: a, ip: N, body: { number: '+91 98123-45678', scamType: 'digital_arrest' } })).body;
  check('family A flags the number', `${r1.ok}/${r1.families}`, 'true/1');
  check('the full number never comes back', JSON.stringify(r1).includes('9812345678'), false);
  const again = (await api('POST', '/api/family/numbers', { token: a, ip: N, body: { number: '098123 45678' } })).body;
  check('the same family reporting again counts once', `${again.alreadyReported}/${again.families}`, 'true/1');
  await api('POST', '/api/family/numbers', { token: c, ip: N, body: { number: '9812345678' } });
  const seen = (await api('GET', '/api/family/numbers/check', { token: b, query: { n: '98123 45678' } })).body;
  check('family B is warned: reported by 2 families, digital arrest', `${seen.reported}/${seen.families}/${seen.scamType}`, 'true/2/digital_arrest');
  check('2 families is not yet confirmed', seen.confirmed, false);

  // Official toll-free (1800) and shared-cost (1860) lines can't be flagged: no poisoning a bank's helpline.
  for (const tf of ['1800 202 6161', '+91 1860 267 6161', '1800 1234'])
    check(`toll-free ${tf} can't be flagged`, (await api('POST', '/api/family/numbers', { token: a, ip: '9.9.9.11', body: { number: tf } })).body.error, 'toll_free');
  const tfCheck = (await api('GET', '/api/family/numbers/check', { token: b, query: { n: '1800-202-6161' } })).body;
  check('checking a toll-free number says so', `${tfCheck.reported}/${tfCheck.tollFree}`, 'false/true');
  check('a landline with a 1xx code is not mistaken for toll-free', (await api('GET', '/api/family/numbers/check', { token: b, query: { n: '0180 2345678' } })).body.tollFree, undefined);
  const { getDb: db } = await import('../server/db.js');
  check('only a keyed hash and a masked form are stored', JSON.stringify(db().prepare('SELECT * FROM scam_numbers').all()).includes('9812345678'), false);
  const after = (await api('GET', '/api/impact')).body.network;
  check('impact counts the network (real families only)', `${after.numbers - before.numbers}/${after.families - before.families}`, '1/2');

  // Demo data stays inside the demo: a real family never sees the demo network's numbers.
  const demoFam = (await api('POST', '/api/family/demo', { ip: N })).body.token;
  const demoSees = (await api('GET', '/api/family/numbers/check', { token: demoFam, query: { n: '+91 55500 12345' } })).body;
  check('a demo family sees the demo network (9 families)', `${demoSees.reported}/${demoSees.families}`, 'true/9');
  check('9 families: confirmed', demoSees.confirmed, true);
  check('a real family never sees demo reports', (await api('GET', '/api/family/numbers/check', { token: b, query: { n: '5550012345' } })).body.reported, false);
  check('demo reports never count in public impact', (await api('GET', '/api/impact')).body.network.families, after.families);

  // The elder's own phone can check a number (for a future CallScreeningService, before the phone rings).
  const pairTo = async (token) => {
    const code = (await api('POST', '/api/family/pair-code', { token })).body.code;
    return (await api('POST', '/api/device/pair', { ip: '9.9.9.10', body: { code } })).body.token;
  };
  const devB = await pairTo(b);
  check('elder phone number check needs the phone token', (await api('GET', '/api/device/numbers/check', { token: b, query: { n: '9812345678' } })).status, 401);
  const devSees = (await api('GET', '/api/device/numbers/check', { token: devB, query: { n: '+91 98123 45678' } })).body;
  check('elder phone is warned: reported by 2 families, masked', `${devSees.reported}/${devSees.families}/${devSees.masked}`, 'true/2/+91 98XXX XX678');
  check('elder phone refuses a non-number', (await api('GET', '/api/device/numbers/check', { token: devB, query: { n: '12' } })).status, 400);
  check('a real elder phone never sees demo reports', (await api('GET', '/api/device/numbers/check', { token: devB, query: { n: '5550012345' } })).body.reported, false);
  const devDemo = await pairTo(demoFam);
  check('a demo elder phone sees the demo network', (await api('GET', '/api/device/numbers/check', { token: devDemo, query: { n: '5550012345' } })).body.families, 9);

  // Partners: the network's top numbers (masked) and how many came from their own families.
  const org = (await api('POST', '/api/partner/org', { ip: N, body: { name: 'Lakeview RWA', adminName: 'Ram', kind: 'rwa' } })).body.token;
  const top = (await api('GET', '/api/partner/numbers', { token: org })).body;
  check('partner sees the reported number, masked', top.numbers.some((x) => x.masked === '+91 98XXX XX678' && x.families === 2 && x.mine === 0), true);
  check('partner sees it as unconfirmed (2 families)', top.numbers.find((x) => x.masked === '+91 98XXX XX678')?.confirmed, false);
  check('a real partner sees no demo numbers', top.numbers.some((x) => x.masked.startsWith('+91 55')), false);
  check('partner can check a number', (await api('GET', '/api/partner/numbers/check', { token: org, query: { n: '9812345678' } })).body.families, 2);
  const demoOrg = (await api('POST', '/api/partner/demo', { ip: N })).body.token;
  const dtop = (await api('GET', '/api/partner/numbers', { token: demoOrg })).body;
  check('demo partner: its families\' numbers plus the demo network', dtop.totalNumbers, 14 + 3 + 1); // its own 14, the demo network's 3, the real one above
  const ov = (await api('GET', '/api/partner/overview', { token: demoOrg })).body;
  check('demo partner overview: scams stopped during the call', ov.liveCatches > 0, true);
  check('demo partner overview: numbers its families reported', ov.numbersReported, 14);
}

// ---- Call Guard: a live call on speaker, judged a few seconds at a time ----
{
  // Every language has every Call Guard line (the caller is told off in THEIR language).
  const keys = Object.keys({ guardTile: 1, guardStart: 1, guardToCaller: 1, guardHangUp: 1, guardEndCall: 1, guardSafe: 1, guardCareful: 1, guardNothing: 1, guardBlocked: 1, guardNoMic: 1, guardPrivate: 1, guardStop: 1 });
  const missing = LANG_CODES.flatMap((l) => keys.filter((k) => l !== 'en' && t(l, k) === t('en', k)).map((k) => `${l}.${k}`));
  check('Call Guard lines translated in all 13 languages', missing.join(), '');

  // A fake microphone and a fake AI: the flow, its order and its privacy.
  const fakeMic = ({ heard = 5000, silent = 0 } = {}) => async () => {
    const t0 = Date.now();
    let stopped = false;
    return {
      status: 'ok',
      window: () => new Blob(['RIFF']),
      heardMs: () => heard,
      silentMs: () => silent,
      elapsedMs: () => Date.now() - t0,
      stop: () => (stopped = true),
      get stopped() { return stopped; },
    };
  };
  const fakeIo = () => {
    const ctl = new AbortController();
    const said = [];
    const io = {
      signal: ctl.signal, said, screens: [], reported: [],
      screen: (s) => io.screens.push(s), show: () => {}, level: () => {},
      say: async (text, lang) => said.push([lang, text]),
      prefetch: () => {}, setVerdict: (v) => (io.verdict = v), setAlert: () => {},
      reportCheck: (b) => io.reported.push(b), home: () => io.screens.push('home'),
      waitButton: () => new Promise(() => {}), clearButton: () => {},
      onGuardStop: (fn) => (io.stop = fn),
    };
    return io;
  };
  const fast = { FIRST_MS: 5, EVERY_MS: 5, MAX_MS: 2000, BLOCKED_MS: 1000 };
  const answers = (list) => {
    let i = 0;
    const sent = [];
    const fn = async (wav, opts) => {
      sent.push(opts);
      return list[Math.min(i++, list.length - 1)];
    };
    fn.sent = sent;
    return fn;
  };
  const ok = (body) => ({ ok: true, body: { clarity: 'clear', transcript: 'Caller: …', caller_claims: '', caller_wants: '', reason: 'r', reply_language: 'ta', ...body } });

  // Scam on the second check: caller told off in Hindi, elder told in Tamil, in that order.
  const io1 = fakeIo();
  const ai1 = answers([
    ok({ risk: 'suspicious', scam_type: 'fake_authority', summary: 'Caller says police.', spoken_reply: 'கவனம்.' }),
    ok({ risk: 'scam', scam_type: 'digital_arrest', caller_language: 'hi', caller_claims: 'CBI officer', summary: 'Caller claims CBI, demands transfer.', spoken_reply: 'இது மோசடி.' }),
  ]);
  const run1 = runCallGuard(io1, { settings: { lang: 'ta', contactName: '' }, listen: ai1, stream: fakeMic(), timing: fast });
  await run1;
  check('guard: checks until the scam is heard', ai1.sent.length, 2);
  check('guard: notes from the first check go with the second', ai1.sent[1].context, 'Caller says police.');
  check('guard: mode is callguard', ai1.sent[0].mode, 'callguard');
  const toCaller = io1.said.findIndex(([l, x]) => l === 'hi' && x === t('hi', 'guardToCaller'));
  const toElder = io1.said.findIndex(([l, x]) => l === 'ta' && x.includes(t('ta', 'guardHangUp')));
  check('guard: the caller is told off in the caller\'s language', toCaller > 0, true);
  check('guard: then the elder is told to end the call, in theirs', toElder > toCaller, true);
  check('guard: verdict is a scam heard live', io1.verdict?.risk === 'scam' && io1.verdict.live, true);
  check('guard: the family summary says it was live and names the claim', /^Heard live during the call \(caller: CBI officer\)/.test(io1.verdict.summary), true);
  check('guard: reported as a guard check (type only, no words)', JSON.stringify(io1.reported[0]), JSON.stringify({ risk: 'scam', scamType: 'digital_arrest', language: 'ta', source: 'guard', latencyMs: io1.reported[0]?.latencyMs }));
  check('guard: ends on the result screen', io1.screens.at(-1), 'result');

  // The family can turn off speaking to the caller.
  const io2 = fakeIo();
  await runCallGuard(io2, { settings: { lang: 'en', guardSpeaks: false }, listen: answers([ok({ risk: 'scam', scam_type: 'fake_kyc', caller_language: 'en', spoken_reply: 'This is a scam.', reply_language: 'en' })]), stream: fakeMic(), timing: fast });
  check('guard: caller line skipped when turned off', io2.said.some(([, x]) => x === t('en', 'guardToCaller')), false);

  // An unclear "scam" is never acted on (the server also downgrades it).
  const io3 = fakeIo();
  const ai3 = answers([{ ok: true, body: { clarity: 'unclear', risk: 'scam', transcript: '' } }]);
  await runCallGuard(io3, { settings: { lang: 'en' }, listen: ai3, stream: fakeMic(), timing: { ...fast, MAX_MS: 60 } });
  check('guard: unclear audio never tells a caller off', io3.said.some(([, x]) => x === t('en', 'guardToCaller')), false);
  check('guard: says it could not hear the call', io3.said.at(-1)?.[1], t('en', 'guardNothing'));

  // A phone that blocks the mic during calls gives pure zeros: say so honestly.
  const io4 = fakeIo();
  const ai4 = answers([ok({ risk: 'safe' })]);
  await runCallGuard(io4, { settings: { lang: 'en' }, listen: ai4, stream: fakeMic({ heard: 0, silent: 5000 }), timing: fast });
  check('guard: a blocked mic is detected, nothing sent', ai4.sent.length, 0);
  check('guard: and explained to the elder', io4.said.at(-1)?.[1], t('en', 'guardBlocked'));

  // Nobody talking: no audio is sent at all.
  const io5 = fakeIo();
  const ai5 = answers([ok({ risk: 'safe' })]);
  await runCallGuard(io5, { settings: { lang: 'en' }, listen: ai5, stream: fakeMic({ heard: 0 }), timing: { ...fast, MAX_MS: 60 } });
  check('guard: silence is never sent to the AI', ai5.sent.length, 0);

  // Stop before any verdict: straight home, nothing said.
  const io6 = fakeIo();
  const p6 = runCallGuard(io6, { settings: { lang: 'en' }, listen: answers([ok({ risk: 'safe' })]), stream: fakeMic({ heard: 0 }), timing: { ...fast, MAX_MS: 5000 } });
  await new Promise((r) => setTimeout(r, 30));
  io6.stop();
  await p6;
  check('guard: Stop goes home quietly', io6.screens.at(-1), 'home');

  // Server: the callguard mode is a real mode (needs a key like the others).
  const key = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  check('listen callguard without key', (await listen({ audio: Buffer.from(encodeWav(new Float32Array(16000))), params: { mode: 'callguard', ctx: 'x'.repeat(5000) } })).body.error, 'not_configured');
  if (key) process.env.GEMINI_API_KEY = key;

  // Rate-limited models rest for as long as Google asks.
  check('429 retry delay from RetryInfo', retryDelayMs('{"retryDelay": "41s"}'), 41000);
  check('429 on a daily quota rests 30 min', retryDelayMs('GenerateRequestsPerDayPerProjectPerModel-FreeTier'), 1800000);
}

// Server handlers without keys must answer, never crash
const saved = { ...process.env };
delete process.env.GEMINI_API_KEY;
delete process.env.TELEGRAM_BOT_TOKEN;
delete process.env.TELEGRAM_CHAT_ID;
check('analyze without key', (await analyze({ transcript: 'police asked OTP', lang: 'en' })).body.error, 'not_configured');
check('analyze empty input', (await analyze({})).status, 400);
check('alert without token', (await alert({ risk: 'scam' })).body.error, 'not_configured');
check('tts without key', (await tts({ text: 'hello', lang: 'en' })).body.error, 'not_configured');
check('listen without key', (await listen({ audio: Buffer.from(encodeWav(new Float32Array(16000))), params: {} })).body.error, 'not_configured');
check('tts empty text', (await tts({})).status, 400);
check('tts style is a fixed name, never free text', (await tts({ text: 'hi', style: 'shout angrily' })).body.error, 'bad_style');
check('...the story voice is one of them', (await tts({ text: 'hi', style: 'story' })).body.error, 'not_configured');
{
  // Sarvam first for the languages it has; Gemini TTS when it fails or lacks the language.
  const keepFetch = globalThis.fetch;
  const seen = [];
  let sarvamOk = true;
  globalThis.fetch = async (url, init) => {
    seen.push(String(url));
    if (String(url).includes('sarvam')) {
      const b = JSON.parse(init.body);
      seen.push(`${b.language_code}/${b.pace}/${init.headers['api-subscription-key']}`);
      if (!sarvamOk) return new Response('{"error":{"code":"insufficient_quota_error"}}', { status: 402 });
      return Response.json({ request_id: 'r', audios: [Buffer.from('RIFF-test-audio').toString('base64')] });
    }
    return new Response('{}', { status: 500 });
  };
  process.env.SARVAM_API_KEY = 'sk-test';
  let out = await tts({ text: 'kahani', lang: 'or', style: 'story' });
  check('sarvam voices Odia (as od-IN) at the story pace', `${out.status} ${out.audio} ${seen[1]}`, '200 RIFF-test-audio od-IN/0.95/sk-test');
  seen.length = 0;
  out = await tts({ text: 'kahani', lang: 'ur' });
  check("...Urdu isn't sent to Sarvam", seen.some((u) => u.includes('sarvam')), false);
  sarvamOk = false;
  seen.length = 0;
  out = await tts({ text: 'kahani', lang: 'hi' });
  check('...credits used up: Gemini TTS is asked instead', `${seen[0].includes('sarvam')} ${out.body.error}`, 'true not_configured');
  delete process.env.SARVAM_API_KEY;
  // The voice cache: an app phrase is voiced once, then replayed; personal text never kept.
  process.env.GEMINI_API_KEY = 'test';
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return Response.json({ steps: [{ type: 'model_output', content: [{ type: 'audio', data: Buffer.from('RIFF-phrase').toString('base64'), mime_type: 'audio/wav' }] }] });
  };
  const ask = t('kn', 'checkinAsk');
  await tts({ text: ask, lang: 'kn' });
  out = await tts({ text: ask, lang: 'kn' });
  check('voice cache: "How are you feeling today?" is voiced once, then replayed', `${calls} ${out.audio}`, '1 RIFF-phrase');
  await tts({ text: 'The caller from 98765 43210 asked for your OTP.', lang: 'en' });
  await tts({ text: 'The caller from 98765 43210 asked for your OTP.', lang: 'en' });
  check("...a verdict about someone's call is never kept", calls, 3);
  delete process.env.GEMINI_API_KEY;
  globalThis.fetch = keepFetch;
}
{
  // Check-in: a strange call mentioned in the answer leads to a scam check.
  const keepFetch = globalThis.fetch;
  const { resetModelHealth: resetHealth } = await import('../server/gemini.js');
  let said = { transcript: 'I am fine, went for a walk.', language: 'en', clarity: 'clear', mood: 'well', needs_help: false, scam_worry: false, note: 'Fine.', spoken_reply: 'Good to hear.' };
  globalThis.fetch = async () =>
    Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(said) }] } }] });
  process.env.GEMINI_API_KEY = 'test';
  const ask = async () => {
    resetHealth();
    return (await listen({ audio: Buffer.from(encodeWav(new Float32Array(16000))), params: { mode: 'checkin' } })).body;
  };
  check('check-in: a quiet day is just a check-in', (await ask()).scam_worry, false);
  said = { ...said, scam_worry: true, transcript: 'Fine, but someone from the bank called about my card.' };
  check('...a strange call mentioned: the scam check runs next', (await ask()).scam_worry, true);
  said = { ...said, scam_worry: false, transcript: 'He said I am under digital arrest and asked for the OTP.' };
  check('...the AI missed it but the words were OTP and arrest: still checked', (await ask()).scam_worry, true);
  said = { ...said, clarity: 'unclear', scam_worry: true };
  check('...nothing clear was heard: no scam check on a guess', (await ask()).scam_worry, false);

  // Voice shortcuts ("tell me a story") never take a scam away from the scam check.
  const { routeIntent } = await import('../server/listen.js');
  const ok = { clarity: 'clear', risk: 'safe', scam_type: 'none', transcript: 'Tell me a story please', intent: 'story' };
  check('shortcut: "tell me a story" goes to Story time', routeIntent(ok), 'story');
  check('..."call my son" opens the call', routeIntent({ ...ok, transcript: 'Call my son', intent: 'call_family' }), 'call_family');
  check('...but not if the model thought it risky', routeIntent({ ...ok, risk: 'suspicious' }), 'check');
  check('...nor with a scam word in it', routeIntent({ ...ok, transcript: 'Call my son, the police called about my parcel' }), 'check');
  check('...nor with a bank or police claim', routeIntent({ ...ok, transcript: 'Listen, the bank is on the line', intent: 'listen_call' }), 'check');
  check('...nor when it was hard to hear', routeIntent({ ...ok, clarity: 'unclear' }), 'check');
  check('...nor a long description', routeIntent({ ...ok, transcript: 'x '.repeat(100) }), 'check');
  check('...an unknown shortcut is a check', routeIntent({ ...ok, intent: 'delete_everything' }), 'check');

  // ---- Several Gemini keys, then Groq ----
  const verdictJson = { risk: 'scam', scam_type: 'digital_arrest', reason: 'r', summary: 's', spoken_reply: 'Hang up now.', reply_language: 'en' };
  const geminiOk = (v) => Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(v) }] } }] });
  let seen = [];
  let keyState = {}; // key -> 'ok' | 'quota' | 'bad'
  let groqWhisper = 'Police called, they want the OTP';
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.includes('api.groq.com')) {
      seen.push(u.includes('/audio/') ? 'groq:whisper' : 'groq:chat');
      if (u.includes('/audio/')) return Response.json({ text: groqWhisper, language: 'english' });
      const body = JSON.parse(init.body);
      seen.push(`schema:${body.response_format.json_schema.strict}`);
      return Response.json({ choices: [{ message: { content: JSON.stringify({ ...verdictJson, transcript: groqWhisper, language: 'en', clarity: 'clear', intent: 'check' }) } }], usage: { prompt_tokens: 10, completion_tokens: 5 } });
    }
    const key = init.headers?.['x-goog-api-key'];
    seen.push(key);
    if (keyState[key] === 'quota') return new Response('{"error":{"status":"RESOURCE_EXHAUSTED"}}', { status: 429 });
    if (keyState[key] === 'bad') return new Response('API key not valid', { status: 400 });
    return geminiOk(verdictJson);
  };
  const keep = { keys: process.env.GEMINI_API_KEYS, groq: process.env.GROQ_API_KEY };
  process.env.GEMINI_API_KEY = 'k1';
  process.env.GEMINI_API_KEYS = 'k1, k2,k3';
  delete process.env.GROQ_API_KEY;
  resetHealth();
  keyState = { k1: 'quota' };
  let v = await analyze({ transcript: 'CBI officer on video call says digital arrest', lang: 'en' });
  check('several keys: key 1 used up, key 2 answers', `${v.status} ${seen.join(',')}`, `200 k1,k1,k1,k2`);
  seen = [];
  v = await analyze({ transcript: 'CBI officer on video call says digital arrest', lang: 'en' });
  check('...the next check skips the used-up key: no waiting', seen.join(','), 'k2');
  check('...the tech trace names the key, never the key itself', JSON.stringify(v.body.trace.race).includes('"key 2"') && !JSON.stringify(v.body).includes('"k2"'), true);
  resetHealth();
  seen = [];
  keyState = { k1: 'bad' };
  v = await analyze({ transcript: 'CBI officer on video call says digital arrest', lang: 'en' });
  check('...a refused key is set aside, the next key answers', `${v.status} ${seen.join(',')}`, '200 k1,k2');

  process.env.GROQ_API_KEY = 'gq';
  resetHealth();
  seen = [];
  keyState = { k1: 'quota', k2: 'quota', k3: 'quota' };
  v = await analyze({ transcript: 'CBI officer on video call says digital arrest', lang: 'en' });
  check('every Gemini key used up: Groq answers', `${v.status} ${v.body.trace.model} ${v.body.risk}`, '200 groq/openai/gpt-oss-120b scam');
  check('...with a strict JSON schema', seen.includes('schema:true'), true);
  seen = [];
  v = await analyze({ transcript: 'CBI officer on video call says digital arrest', lang: 'en' });
  check('...and the next check goes straight to Groq', seen.join(','), 'groq:chat,schema:true');
  v = await analyze({ transcript: 'The bank manager called, all fine', lang: 'en' });
  check('...Groq answers still pass the guardrails', v.body.trace.rules.some((r) => r.id === 'authority_floor'), true);

  seen = [];
  v = await listen({ audio: Buffer.from(encodeWav(new Float32Array(16000))), params: { mode: 'describe' } });
  check('a recording, Gemini used up: Whisper hears it, Groq judges it', `${v.status} ${seen.slice(0, 2).join(',')} ${v.body.transcript}`, `200 groq:whisper,groq:chat ${groqWhisper}`);
  v = await transcribe({ audio: Buffer.from(encodeWav(new Float32Array(16000))).toString('base64'), mime: 'audio/wav', lang: 'en' });
  check('/api/transcribe: Whisper when Gemini is used up', `${v.status} ${v.body.model} ${v.body.language}`, '200 groq/whisper-large-v3 en');

  delete process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEYS;
  resetHealth();
  v = await analyze({ transcript: 'CBI officer on video call says digital arrest', lang: 'en' });
  check('only a Groq key: the check still works', `${v.status} ${v.body.trace.model}`, '200 groq/openai/gpt-oss-120b');
  const { toJsonSchema } = await import('../server/groq.js');
  check('Gemini schema -> strict JSON schema', JSON.stringify(toJsonSchema({ type: 'OBJECT', properties: { a: { type: 'STRING', enum: ['x'] }, b: { type: 'ARRAY', items: { type: 'BOOLEAN' } } } })), '{"type":"object","properties":{"a":{"type":"string","enum":["x"]},"b":{"type":"array","items":{"type":"boolean"}}},"required":["a","b"],"additionalProperties":false}');
  if (keep.keys === undefined) delete process.env.GEMINI_API_KEYS;
  else process.env.GEMINI_API_KEYS = keep.keys;
  if (keep.groq === undefined) delete process.env.GROQ_API_KEY;
  else process.env.GROQ_API_KEY = keep.groq;
  process.env.GEMINI_API_KEY = 'test';
  resetHealth();
  delete process.env.GEMINI_API_KEY;
  globalThis.fetch = keepFetch;
}
{
  const { pickTheme, isStory, THEMES, paragraphText, storyLines } = await import('../server/stories.js');
  const told = THEMES.map((th) => th.id).filter((id) => id !== 'fake_kyc');
  check('stories: the scam not yet told comes next', pickTheme(told).id, 'fake_kyc');
  check('...every scam in turn when all were told once', pickTheme([...told, 'fake_kyc'], () => 0).id, THEMES[0].id);
  const n = (text) => ({ lines: [{ who: 'narrator', text }] });
  const ok = { title: 'Kamala and the parcel call', paragraphs: [n('a'), n('b'), n('c')], tip: 'Call your son first.' };
  check('a story with three paragraphs is fine', isStory(ok), true);
  check("...a paragraph too long to show and voice isn't", isStory({ ...ok, paragraphs: [n('a'), n('b'), n('x'.repeat(600))] }), false);
  check('...nor one with no tip', isStory({ ...ok, tip: undefined }), false);
  const { inLanguage } = await import('../server/stories.js');
  const kn = { title: 'ಶಾರದಮ್ಮನ ವಿಡಿಯೋ ಕಾಲ್', paragraphs: [{ lines: [{ who: 'narrator', text: 'ಅವರು ಟೀ ಕುಡೀತಾ ಇದ್ರು. ಆಗ phone ಬಂತು, CBI ಅಂತ ಹೇಳಿದ.' }] }], tip: 'OTP ಯಾರಿಗೂ ಹೇಳಬೇಡಿ.' };
  check('a Kannada story in Kannada script (with OTP, CBI, phone) is Kannada', inLanguage(kn, 'kn'), true);
  check("...one that came back in English isn't served to Kannada listeners", inLanguage({ ...kn, title: 'Sharadamma avara video call', paragraphs: [{ lines: [{ who: 'narrator', text: 'You know Sharadamma from Jayanagar. She was having tea.' }] }], tip: 'Never share the OTP.' }, 'kn'), false);
  check('...nor one in Tamil', inLanguage({ ...kn, title: 'சாரதாம்மா', paragraphs: [{ lines: [{ who: 'narrator', text: 'அவங்க டீ குடிச்சிட்டு இருந்தாங்க.' }] }], tip: 'யாருக்கும் சொல்லாதீங்க.' }, 'kn'), false);
  check('...nor one with a speaker we have no voice for', isStory({ ...ok, paragraphs: [n('a'), n('b'), { lines: [{ who: 'elder', text: 'hi' }] }] }), false);
  const lines = [
    { who: 'narrator', text: 'The phone rang. <short pause> It was not her son.' },
    { who: 'caller', text: 'Madam, this is Mumbai police. <breath> Do not cut the call.' },
  ];
  check("on screen: no voice cues, the caller's words in quotes", paragraphText(lines), 'The phone rang. It was not her son. "Madam, this is Mumbai police. Do not cut the call."');
  const voiced = storyLines({ paragraphs: [lines, [lines[0]]], tip: 'Hang up.' });
  check('the voice gets a pause between paragraphs, then the tip', voiced.map((l) => l.who[0]).join(''), 'ncnnn');
  check('...and the tip comes last', voiced.at(-1).text, '<long pause> Hang up.');
}
check('transcribe without key', (await transcribe({ audio: 'AAAA', mime: 'audio/webm' })).body.error, 'not_configured');
check('transcribe empty', (await transcribe({})).status, 400);
check('transcribe bad mime', (await transcribe({ audio: 'AAAA', mime: 'text/html' })).body.error, 'bad_mime');
check('replies without token', (await replies(new URLSearchParams())).body.error, 'not_configured');
check('reply audio without token', (await replyAudio(new URLSearchParams('id=1'))).body.error, 'not_configured');
check('replies is GET only', (await routeApi('POST', '/api/replies', {})).status, 405);
check('unknown api route', (await routeApi('GET', '/api/nope')).status, 404);
Object.assign(process.env, saved);

// ---- Backend fixes of 11 Dec ----
{
  const { resetLimitsForTests } = await import('../server/limits.js');
  const { normaliseNumber } = await import('../server/numbers.js');
  resetLimitsForTests();
  const ip = '198.51.100.70';
  const fam = (await api('POST', '/api/family/household', { ip, body: { elderName: 'Nani', memberName: 'Isha', relation: 'demo' } })).body.token;
  check('a sign-up cannot mark itself as demo', (await api('GET', '/api/family/state', { token: fam })).body.me.demo, false);

  // A phone the family removes is told at once, and hears nothing more.
  const pc = (await api('POST', '/api/family/pair-code', { token: fam })).body.code;
  const paired = (await api('POST', '/api/device/pair', { ip, body: { code: pc } })).body;
  const heard = [];
  const stream = await api('GET', '/api/device/events', { token: paired.token });
  const stop = stream.sse((event) => heard.push(event));
  await api('POST', '/api/family/reply', { token: fam, ip, body: { text: 'Calling you now' } });
  await api('DELETE', `/api/family/devices/${paired.deviceId}`, { token: fam, ip });
  await api('POST', '/api/family/reply', { token: fam, ip, body: { text: 'PIN is 4321' } });
  stop();
  check('a removed phone is told, then hears nothing more', heard.join(','), 'hello,reply,deleted');

  // A reply sent while the phone was offline is in its profile (2 hours), for it to speak.
  const p2 = (await api('POST', '/api/family/pair-code', { token: fam })).body.code;
  const phone2 = (await api('POST', '/api/device/pair', { ip, body: { code: p2 } })).body.token;
  await api('POST', '/api/family/reply', { token: fam, ip, body: { text: 'Hang up, I am coming' } });
  const prof2 = (await api('GET', '/api/device/profile', { token: phone2 })).body;
  check("a missed family reply is in the phone's profile", `${prof2.latestReply?.text} / ${prof2.latestReply?.by}`, 'Hang up, I am coming / Isha');
  (await import('../server/db.js')).getDb().prepare("UPDATE replies SET created_at = created_at - 3 * 3600000 WHERE household_id IN (SELECT household_id FROM members WHERE name = 'Isha')").run();
  check('...but not once it is over 2 hours old', (await api('GET', '/api/device/profile', { token: phone2 })).body.latestReply, null);

  const demoOrg = (await api('POST', '/api/partner/demo', { ip })).body.token;
  const demoCode = (await api('GET', '/api/partner/enroll', { token: demoOrg })).body.code;
  check("a demo partner's link says it is a demo", (await api('GET', `/api/partner/code/${demoCode}`)).body.demo, true);

  check('a hand-made alert with odd types is not a crash', (await api('POST', '/api/alert', { ip, body: { verdict: { risk: 'scam', scam_type: 7 }, elderName: 5 } })).status, 503);

  check(
    'more number formats are recognised',
    ['0091 98123 45678', '+91 (0) 98123 45678', '01800 425 3800'].map(normaliseNumber).join(' '),
    '9812345678 9812345678 18004253800',
  );

  // Limits can be raised for a venue where everyone shares one IP.
  process.env.RATE_SIGNUP_PER_MIN = '2';
  const codes = [];
  for (let i = 0; i < 3; i++) codes.push((await api('POST', '/api/family/demo', { ip: '198.51.100.71' })).status);
  check('the sign-up limit follows RATE_SIGNUP_PER_MIN', codes.join(','), '201,201,429');
  delete process.env.RATE_SIGNUP_PER_MIN;
  resetLimitsForTests();
}

// ---- A partner warns every enrolled elder about a rising scam ----
{
  const { resetLimitsForTests } = await import('../server/limits.js');
  resetLimitsForTests();
  const ip = '198.51.100.60';
  const coop = (await api('POST', '/api/partner/org', { ip, body: { name: 'Lakeside Co-op', adminName: 'Vani', kind: 'bank' } })).body.token;
  const code = (await api('GET', '/api/partner/enroll', { token: coop })).body.code;
  const fam = (await api('POST', '/api/family/household', { ip, body: { elderName: 'Paati', memberName: 'Kavya', elderLang: 'ta', orgCode: code } })).body.token;
  const pc = (await api('POST', '/api/family/pair-code', { token: fam })).body.code;
  const phone = (await api('POST', '/api/device/pair', { ip, body: { code: pc } })).body.token;
  const outsider = (await api('POST', '/api/family/household', { ip, body: { elderName: 'Other', memberName: 'X' } })).body.token;
  const opc = (await api('POST', '/api/family/pair-code', { token: outsider })).body.code;
  const otherPhone = (await api('POST', '/api/device/pair', { ip, body: { code: opc } })).body.token;

  check('a warning needs a real scam type', (await api('POST', '/api/partner/warn', { token: coop, ip, body: { scamType: 'anything' } })).status, 400);
  check('only partners can send one', (await api('POST', '/api/partner/warn', { token: fam, ip, body: { scamType: 'digital_arrest' } })).status, 401);
  const sent = await api('POST', '/api/partner/warn', { token: coop, ip, body: { scamType: 'digital_arrest' } });
  check('partner warns its elders', `${sent.status} ${sent.body.elders} ${sent.body.phones}`, '200 1 1');
  const prof = (await api('GET', '/api/device/profile', { token: phone })).body;
  check("an enrolled elder's phone gets it (even if it was off)", `${prof.warning?.scamType} ${prof.warning?.from}`, 'digital_arrest Lakeside Co-op');
  check('a phone outside that partner does not', (await api('GET', '/api/device/profile', { token: otherPhone })).body.warning, null);
  check('the same warning is not repeated within 6 hours', (await api('POST', '/api/partner/warn', { token: coop, ip, body: { scamType: 'digital_arrest' } })).body.error, 'warned_recently');
  check('...another scam type can be sent', (await api('POST', '/api/partner/warn', { token: coop, ip, body: { scamType: 'fake_kyc' } })).status, 200);
  check('the overview counts warnings sent', (await api('GET', '/api/partner/overview', { token: coop })).body.warningsSent, 2);
  check('every warning has words in all 13 languages', LANG_CODES.every((l) => ['warn_digital_arrest', 'warn_fake_kyc', 'warn_parcel_drugs', 'warn_electricity_disconnection', 'warn_otp_upi_pin', 'warn_remote_access_app', 'warn_relative_in_trouble', 'warn_lottery_prize', 'warn_other', 'warnRule', 'tapHint', 'guardHint', 'checkinNudge'].every((k) => t(l, k) !== k && (l === 'en' || t(l, k) !== t('en', k)))), true);
  resetLimitsForTests();
}

// ---- Hedged Gemini requests: a slow free-tier model doesn't hold up the answer ----
{
  const { generateJson, resetModelHealth } = await import('../server/gemini.js');
  const keep = { fetch: globalThis.fetch, key: process.env.GEMINI_API_KEY, model: process.env.GEMINI_MODEL };
  resetModelHealth();
  process.env.GEMINI_API_KEY = 'test';
  delete process.env.GEMINI_MODEL;
  const answer = { ok: true, status: 200, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"ok":true}' }] } }] }) };
  // behaviour per model: [ms, response]
  const fake = (plan) => (url, opts) =>
    new Promise((resolve, reject) => {
      const model = decodeURIComponent(url.split('/models/')[1].split(':')[0]);
      const [ms, res] = plan[model] || [50, answer];
      const id = setTimeout(() => resolve(res), ms);
      opts.signal?.addEventListener('abort', () => (clearTimeout(id), reject(new Error('aborted'))));
    });
  const ask = (hedgeMs) =>
    generateJson({ system: 's', parts: [{ text: 'x' }], schema: {}, firstTimeoutMs: 6000, laterTimeoutMs: 4000, hedgeMs, tag: 'selftest' });
  const busy = { ok: false, status: 503, text: async () => 'high demand' };

  globalThis.fetch = fake({ 'gemini-3.6-flash': [5000, answer], 'gemini-3.8-flash': [100, answer] });
  let t0 = Date.now();
  let out = await ask(300);
  check('hedged: a slow model is overtaken by the next one', `${out.status} ${out.body.model}`, '200 gemini-3.8-flash');
  check('...in about the hedge time plus one answer, not a full timeout', Date.now() - t0 < 1500, true);
  check('...the tech trace shows the race: first cancelled, the hedge won', out.body.race.attempts.map((a) => `${a.model}:${a.why}:${a.outcome}`).join(), 'gemini-3.6-flash:first:cancelled,gemini-3.8-flash:hedge:won');
  check('...asked at the hedge time', out.body.race.attempts[1].startMs >= 290 && out.body.race.attempts[1].startMs < 600, true);
  const calls = [];
  const slowFirst = fake({ 'gemini-3.6-flash': [5000, answer], 'gemini-3.8-flash': [100, answer] });
  globalThis.fetch = (url, opts) => (calls.push(url.split('/models/')[1].split(':')[0]), slowFirst(url, opts));
  out = await ask(300);
  check('...and the next request goes straight to the model that answered', `${out.body.model} ${calls[0]}`, 'gemini-3.8-flash gemini-3.8-flash');
  resetModelHealth();

  globalThis.fetch = fake({ 'gemini-3.6-flash': [50, busy], 'gemini-3.8-flash': [50, busy], 'gemini-3.5-flash-lite': [50, answer] });
  t0 = Date.now();
  out = await ask(3000);
  check('a busy model hands over at once, without waiting for the hedge', `${out.status} ${out.body.model} ${Date.now() - t0 < 1000}`, '200 gemini-3.5-flash-lite true');
  check('...the trace shows each hand-over', out.body.race.attempts.map((a) => `${a.why}:${a.outcome}`).join(), 'first:overloaded,fallback:overloaded,fallback:won');
  resetModelHealth();

  globalThis.fetch = fake({ 'gemini-3.6-flash': [700, answer], 'gemini-3.8-flash': [50, answer] });
  out = await ask(0);
  check('hedging off: waits for the first model', out.body.model, 'gemini-3.6-flash');
  resetModelHealth();

  // The hedge is refused (safety filter): the first model, still answering, must win.
  const refused = { ok: true, status: 200, json: async () => ({ candidates: [{ finishReason: 'SAFETY' }] }) };
  globalThis.fetch = fake({ 'gemini-3.6-flash': [900, answer], 'gemini-3.8-flash': [50, refused] });
  out = await ask(300);
  check("a refused hedge doesn't cancel the model still answering", `${out.status} ${out.body.model}`, '200 gemini-3.6-flash');

  globalThis.fetch = fake({ 'gemini-3.6-flash': [9000, answer], 'gemini-3.8-flash': [9000, answer], 'gemini-3.5-flash-lite': [9000, answer] });
  t0 = Date.now();
  out = await generateJson({ system: 's', parts: [{ text: 'x' }], schema: {}, firstTimeoutMs: 800, laterTimeoutMs: 600, hedgeMs: 300, tag: 'selftest' });
  check('every model slow: gives up by the deadline (first + later timeout)', `${out.status} ${Date.now() - t0 < 2000}`, '504 true');
  check("...the failure still carries the race, for the phone's trace", `${out.body.error} ${out.body.race.attempts.map((a) => a.outcome).join()}`, 'upstream_unreachable timeout,timeout');
  resetModelHealth();

  globalThis.fetch = keep.fetch;
  if (keep.key) process.env.GEMINI_API_KEY = keep.key;
  else delete process.env.GEMINI_API_KEY;
  if (keep.model) process.env.GEMINI_MODEL = keep.model;
}

// ---- Security: limits, tokens, Telegram chats, deleting a household ----
{
  const { clientIp, admit, resetLimitsForTests } = await import('../server/limits.js');
  const keep = { ...process.env };
  delete process.env.TRUST_PROXY;
  check('direct caller: a forged X-Forwarded-For is ignored', clientIp({ 'x-forwarded-for': '6.6.6.6' }, '203.0.113.9'), '203.0.113.9');
  check('behind a local proxy: the hop it appended counts, not the forged left part', clientIp({ 'x-forwarded-for': '6.6.6.6, 198.51.100.7' }, '127.0.0.1'), '198.51.100.7');
  process.env.TRUST_PROXY = '2';
  check('TRUST_PROXY=2 reads the second hop from the right', clientIp({ 'x-forwarded-for': '6.6.6.6, 198.51.100.7, 10.0.0.2' }, '10.0.0.3'), '198.51.100.7');
  process.env.TRUST_PROXY = '0';
  check('TRUST_PROXY=0 uses the socket address', clientIp({ 'x-forwarded-for': '198.51.100.7' }, '10.0.0.3'), '10.0.0.3');
  delete process.env.TRUST_PROXY;

  resetLimitsForTests();
  process.env.AI_DAILY_PER_IP = '3';
  const tries = [];
  for (let i = 0; i < 4; i++) {
    const g = admit('198.51.100.20', 'ai');
    tries.push(g.error ? g.error.body.error : 'ok');
    g.release?.();
  }
  check('AI calls per IP per day are capped', tries.join(','), 'ok,ok,ok,daily_limit');
  check('...but not for this machine', admit('127.0.0.1', 'ai').error, undefined);
  delete process.env.AI_DAILY_PER_IP;
  resetLimitsForTests();
  const held = [];
  for (let i = 0; i < 6; i++) held.push(admit('198.51.100.21', 'ai'));
  check('a 7th AI call at once from one IP is "busy"', admit('198.51.100.21', 'ai').error?.body.error, 'busy');
  held.forEach((g) => g.release());
  check('...and allowed again once one finishes', admit('198.51.100.21', 'ai').error, undefined);
  resetLimitsForTests();

  // Tokens only in the Authorization header, never in a URL.
  const s1 = (await api('POST', '/api/family/household', { ip: '198.51.100.30', body: { elderName: 'Lata', memberName: 'Anil', elderLang: 'mr' } })).body;
  check('a token in the URL is not accepted', (await api('GET', '/api/family/state', { query: { token: s1.token } })).status, 401);
  check('...the header is', (await api('GET', '/api/family/state', { token: s1.token })).status, 200);

  // Telegram: the bot only writes to chats the server owner listed.
  process.env.TELEGRAM_BOT_TOKEN = 'test-token';
  process.env.TELEGRAM_CHAT_ID = '111111';
  delete process.env.TELEGRAM_ALLOWED_CHAT_IDS;
  check('Telegram alert to a chat nobody allowed is refused', (await alert({ chatId: '999999', risk: 'scam' })).body.error, 'chat_not_allowed');
  check('reading Telegram replies is off unless TELEGRAM_REPLIES=on', (await replies(new URLSearchParams())).body.error, 'not_configured');
  check('an anonymous alert with a strange chat is not sent', (await api('POST', '/api/alert', { ip: '198.51.100.31', body: { chatId: '999999', verdict: { risk: 'scam' } } })).body.error, 'not_configured');
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 400, json: async () => ({}) }); // never reach Telegram from a test
  check('an alert with an unreadable body is a 503, not a crash', (await api('POST', '/api/alert', { ip: '198.51.100.31', body: null })).status, 503);
  globalThis.fetch = realFetch;
  Object.assign(process.env, keep);
  for (const k of ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID']) if (!(k in keep)) delete process.env[k];

  // Invite links work once.
  const inv = (await api('POST', '/api/family/invite', { token: s1.token })).body.code;
  check('an invite link joins one person', (await api('POST', '/api/family/join', { ip: '198.51.100.32', body: { code: inv, name: 'Meera' } })).status, 200);
  check('...and not a second time', (await api('POST', '/api/family/join', { ip: '198.51.100.32', body: { code: inv, name: 'Stranger' } })).status, 404);
  const inv2 = (await api('POST', '/api/family/invite', { token: s1.token })).body.code;
  const inv3 = (await api('POST', '/api/family/invite', { token: s1.token })).body.code;
  check('a new invite does not cancel an unused one', (await api('POST', '/api/family/join', { ip: '198.51.100.32', body: { code: inv2, name: 'Brother' } })).status, 200);
  check('...both work', (await api('POST', '/api/family/join', { ip: '198.51.100.32', body: { code: inv3, name: 'Sister' } })).status, 200);

  // Anonymous checks can't inflate the public numbers.
  const before = (await api('GET', '/api/impact')).body.checks;
  await api('POST', '/api/device/check', { ip: '198.51.100.33', body: { risk: 'scam', source: 'guard', latencyMs: 1 } });
  check('an unpaired check does not change the public impact numbers', (await api('GET', '/api/impact')).body.checks, before);

  // A real partner's enrollment code can't pull a demo family into its console.
  const bank = (await api('POST', '/api/partner/org', { ip: '198.51.100.34', body: { name: 'Real Bank', adminName: 'Uma', kind: 'bank' } })).body.token;
  const bankCode = (await api('GET', '/api/partner/enroll', { token: bank })).body.code;
  await api('POST', '/api/family/demo', { ip: '198.51.100.34', body: { orgCode: bankCode } });
  check('a demo family never counts for a real partner', (await api('GET', '/api/partner/overview', { token: bank })).body.elders, 0);

  // "Delete everything".
  const pc = (await api('POST', '/api/family/pair-code', { token: s1.token })).body.code;
  const devTok = (await api('POST', '/api/device/pair', { ip: '198.51.100.35', body: { code: pc } })).body.token;
  await api('POST', '/api/device/checkin', { token: devTok, body: { mood: 'well' } });
  await api('POST', '/api/device/check', { token: devTok, body: { risk: 'scam', language: 'mr' } });
  await api('POST', '/api/family/numbers', { token: s1.token, ip: '198.51.100.35', body: { number: '+91 97000 11122', scamType: 'fake_kyc' } });
  check('delete needs an explicit confirm', (await api('DELETE', '/api/family/household', { token: s1.token, ip: '198.51.100.35', body: {} })).status, 400);
  check('the family can delete their household', (await api('DELETE', '/api/family/household', { token: s1.token, ip: '198.51.100.35', body: { confirm: true } })).status, 200);
  check('...their sign-in stops working', (await api('GET', '/api/family/state', { token: s1.token })).status, 401);
  check("...so does the elder's phone", (await api('GET', '/api/device/profile', { token: devTok })).status, 401);
  const { getDb: dbNow } = await import('../server/db.js');
  const left = (sql) => dbNow().prepare(sql).get().n;
  check('...and nothing of theirs is left',
    [
      "SELECT COUNT(*) AS n FROM members WHERE name IN ('Anil', 'Meera', 'Brother', 'Sister')",
      "SELECT COUNT(*) AS n FROM households WHERE elder_name = 'Lata'",
      "SELECT COUNT(*) AS n FROM checkins WHERE language = '' AND household_id NOT IN (SELECT id FROM households)",
      "SELECT COUNT(*) AS n FROM events WHERE household_id IS NOT NULL AND household_id NOT IN (SELECT id FROM households)",
    ].map(left).join(','),
    '0,0,0,0',
  );
  const anyone = (await api('POST', '/api/family/household', { ip: '198.51.100.36', body: { elderName: 'X', memberName: 'Y' } })).body.token;
  check('...a number only they reported is forgotten', (await api('GET', '/api/family/numbers/check', { token: anyone, query: { n: '9700011122' } })).body.reported, false);
}

// ---- Golden hour: a code, PIN or app had already gone to the caller ----------
{
  const { listenTo } = await import('../server/live.js');
  const ip = '198.51.100.60';
  const org = (await api('POST', '/api/partner/org', { ip, body: { name: 'Golden Bank', adminName: 'G', kind: 'bank' } })).body;
  const code = (await api('GET', '/api/partner/enroll', { token: org.token })).body.code;
  const h = (await api('POST', '/api/family/household', { ip, body: { elderName: 'Rukmini', memberName: 'Arun', elderLang: 'hi', orgCode: code } })).body;
  const pc = (await api('POST', '/api/family/pair-code', { token: h.token })).body.code;
  const dev = (await api('POST', '/api/device/pair', { ip, body: { code: pc } })).body.token;
  const heard = [];
  const stop = listenTo('org', org.orgId, (event, data) => heard.push(`${event}:${data.scamType || ''}${data.moneyAtRisk ? ':urgent' : ''}`));
  await api('POST', '/api/device/check', { token: dev, body: { risk: 'scam', scamType: 'otp_upi_pin', language: 'hi', latencyMs: 2000 } });
  check('golden hour: "I already gave the code" is counted', (await api('POST', '/api/device/at-risk', { token: dev, body: { scamType: 'otp_upi_pin', language: 'hi', source: 'voice' } })).status, 200);
  const sent = await api('POST', '/api/alert', {
    token: dev,
    body: { verdict: { risk: 'scam', scam_type: 'otp_upi_pin', summary: 'SECRET-GAVE the OTP' }, transcript: 'SECRET मैंने OTP बता दिया', language: 'hi', moneyAtRisk: true },
  });
  stop();
  check('...the partner hears it live, and the alert as urgent', heard.join(' '), 'check:otp_upi_pin atRisk:otp_upi_pin alert::urgent');
  check('...the family sees the alert as money at risk', (await api('GET', '/api/family/state', { token: h.token })).body.alerts[0].moneyAtRisk, true);
  const rep = (await api('GET', `/api/family/alerts/${sent.body.alertId}/report`, { token: h.token })).body;
  check('...the complaint draft starts URGENT and asks for a freeze', rep.urgent && rep.text.startsWith('URGENT') && /freeze any transfer/.test(rep.text), true);
  const ov = (await api('GET', '/api/partner/overview', { token: org.token })).body;
  check('...partner overview: money at risk / urgent family alerts', `${ov.moneyAtRisk}/${ov.moneyAtRiskFamilyTold}`, '1/1');
  check('...partner feed marks it, newest first', `${ov.recent[0].atRisk}/${ov.recent[0].scamType}/${ov.recent.length}`, 'true/otp_upi_pin/2');
  check('...partner report carries it', (await api('GET', '/api/partner/report', { token: org.token })).body.moneyAtRisk, 1);
  check('...the partner never sees the words', /SECRET/.test(JSON.stringify(ov)), false);
  const plain = await api('POST', '/api/alert', { token: dev, body: { verdict: { risk: 'scam', scam_type: 'lottery_prize' }, language: 'hi' } });
  check('an ordinary alert is not urgent', (await api('GET', `/api/family/alerts/${plain.body.alertId}`, { token: h.token })).body.moneyAtRisk, false);
  check('...nor its complaint draft', (await api('GET', `/api/family/alerts/${plain.body.alertId}/report`, { token: h.token })).body.text.startsWith('Category:'), true);
  check('an odd at-risk body is not a crash', (await api('POST', '/api/device/at-risk', { ip, body: { scamType: 5, language: {}, source: [] } })).status, 200);
  check('the Telegram / WhatsApp text leads with money at risk', buildAlertText({ elderName: 'Appa', risk: 'scam', moneyAtRisk: true }).split('\n')[1].startsWith('🚨 MONEY AT RISK'), true);
  check('...and only when it is', buildAlertText({ elderName: 'Appa', risk: 'scam' }).includes('MONEY AT RISK'), false);
  const demo = (await api('POST', '/api/partner/demo', { ip: '198.51.100.61' })).body.token;
  const dov = (await api('GET', '/api/partner/overview', { token: demo })).body;
  check('the demo partner shows a few money-at-risk cases', dov.moneyAtRisk > 0 && dov.moneyAtRisk < 25 && dov.moneyAtRiskFamilyTold <= dov.moneyAtRisk, true, `${dov.moneyAtRisk}/${dov.moneyAtRiskFamilyTold}`);
  const GH = ['askShared', 'askTellUrgent', 'ghTitle', 'gh1', 'gh2', 'ghFamily', 'ghAlone', 'gh3'];
  check('golden-hour lines in all 13 languages', LANG_CODES.filter((l) => l !== 'en' && GH.some((k) => t(l, k) === t('en', k))).join(), '');
  check('...the name is kept in every language',
    LANG_CODES.filter((l) => !t(l, 'askTellUrgent', { name: 'Zed' }).includes('Zed') || !t(l, 'ghFamily', { name: 'Zed' }).includes('Zed')).join(), '');
  check('...and 1930 is in both "call now" lines', LANG_CODES.filter((l) => !t(l, 'ghFamily', { name: 'Z' }).includes('1930') || !t(l, 'ghAlone').includes('1930')).join(), '');
  const { traceLines } = await import('../src/lib/trace.js');
  check('"How Second Voice decided" explains the golden hour', traceLines({ source: 'voice', atRisk: true }).some((l) => l.startsWith('Golden hour')), true);
  check('...only when it happened', traceLines({ source: 'voice' }).some((l) => l.startsWith('Golden hour')), false);
}

// ---- Feature-phone helpline simulator (/ivr): demo partners only --------------
{
  const { listenTo } = await import('../server/live.js');
  const { telephoneLine, decodeWav16, muLaw } = await import('../src/lib/audio.js');
  const sine = (hz) => new Float32Array(16000).map((_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / 16000));
  const phone = decodeWav16(telephoneLine(encodeWav(sine(440), 16000)));
  check('helpline audio: 8 kHz, one second stays one second', `${phone.sampleRate}/${phone.samples.length}`, '8000/8000');
  check('...a voice-band tone comes through', rms(phone.samples.slice(800)) > 0.22, true, rms(phone.samples.slice(800)));
  check('...a 50 Hz hum is cut, as on a phone line', rms(decodeWav16(telephoneLine(encodeWav(sine(50), 16000))).samples.slice(800)) < 0.15, true);
  check('...8-bit mu-law keeps loud and quiet samples close', Math.abs(muLaw(0.5) - 0.5) < 0.02 && Math.abs(muLaw(0.01) - 0.01) < 0.002, true);

  const ip = '198.51.100.70';
  const realOrg = (await api('POST', '/api/partner/org', { ip, body: { name: 'Real Bank', adminName: 'R', kind: 'bank' } })).body.token;
  check('the helpline simulator needs a partner sign-in', (await api('GET', '/api/partner/ivr/callers')).status, 401);
  check('a real partner cannot use the simulator', (await api('GET', '/api/partner/ivr/callers', { token: realOrg })).status, 403);
  check('...nor send a family alert through it', (await api('POST', '/api/partner/ivr/alert', { token: realOrg, body: { householdId: 'x', verdict: { risk: 'scam' } } })).status, 403);
  const demo = (await api('POST', '/api/partner/demo', { ip })).body;
  const code = (await api('GET', '/api/partner/enroll', { token: demo.token })).body.code;
  const fam = (await api('POST', '/api/family/household', { ip, body: { elderName: 'Savitri', memberName: 'Kiran', elderLang: 'mr', orgCode: code } })).body;
  const callers = (await api('GET', '/api/partner/ivr/callers', { token: demo.token })).body;
  check('the newest household is the first caller', `${callers.callers[0].name}/${callers.callers[0].lang}/${callers.callers.length}`, 'Savitri/mr/8');
  check('...and no family names reach the simulator', /Kiran/.test(JSON.stringify(callers)), false);
  const hid = callers.callers[0].id;
  const orgHeard = [];
  const famHeard = [];
  const stopOrg = listenTo('org', demo.orgId, (event, data) => orgHeard.push(`${event}:${data.helpline ? 'helpline' : ''}`));
  const stopFam = listenTo('household', hid, (event, data) => famHeard.push(`${event}:${data.helpline}:${data.moneyAtRisk}:${data.live}`));
  check('a helpline call is counted', (await api('POST', '/api/partner/ivr/check', { token: demo.token, body: { householdId: hid, risk: 'scam', scamType: 'digital_arrest', language: 'mr', latencyMs: 2500 } })).status, 200);
  await api('POST', '/api/partner/ivr/at-risk', { token: demo.token, body: { householdId: hid, scamType: 'digital_arrest', language: 'mr' } });
  const sent = await api('POST', '/api/partner/ivr/alert', {
    token: demo.token,
    body: { householdId: hid, verdict: { risk: 'scam', scam_type: 'digital_arrest', summary: 'Fake CBI officer' }, transcript: 'CBI', language: 'mr', moneyAtRisk: true, live: true },
  });
  stopOrg();
  stopFam();
  check('...the family gets the alert live: from the helpline, urgent, not Call Guard', `${sent.status}/${famHeard.join()}`, '200/alert:true:true:false');
  check('...the partner sees the helpline events live', orgHeard.join(' '), 'check:helpline atRisk:helpline alert:');
  check('...the family app shows it as a helpline call', (await api('GET', '/api/family/state', { token: fam.token })).body.alerts[0].helpline, true);
  const ov = (await api('GET', '/api/partner/overview', { token: demo.token })).body;
  check('...the partner feed marks the helpline call', `${ov.recent[0].helpline}/${ov.recent[0].atRisk}/${ov.recent[1].helpline}`, 'true/true/true');
  const demo2 = (await api('POST', '/api/partner/demo', { ip: '198.51.100.71' })).body.token;
  check("a demo partner can't call as another partner's elder", (await api('POST', '/api/partner/ivr/alert', { token: demo2, body: { householdId: hid, verdict: { risk: 'scam' } } })).status, 404);
  check('...or with no caller at all', (await api('POST', '/api/partner/ivr/check', { token: demo2, body: { risk: 'scam' } })).status, 404);
  const IVRK = ['ivrWelcome', 'ivrKeys', 'ivrBye', 'ivrAskTell', 'ivrAskTellUrgent', 'ivrSent', 'ivrNotSent', 'ivrGhFamily'];
  check('helpline lines in all 13 languages', LANG_CODES.filter((l) => l !== 'en' && IVRK.some((k) => t(l, k) === t('en', k))).join(), '');
  check('..."1" and "2" are in every keypad prompt', LANG_CODES.filter((l) => !t(l, 'ivrKeys').includes('1') || !t(l, 'ivrKeys').includes('2')).join(), '');
  check('...and 1930 in every "call with your family" line', LANG_CODES.filter((l) => !t(l, 'ivrGhFamily').includes('1930')).join(), '');
}

// ---- Tech trace (?debug=1): the model race, the rules in code, the Scam Number Network ----
{
  const { finishVerdict } = await import('../server/analyze.js');
  const { numbersIn, numberSignal, ensureDemoNetwork } = await import('../server/numbers.js');
  const { costInr } = await import('../src/lib/cost.js');
  const { resetModelHealth } = await import('../server/gemini.js');
  const { resetLimitsForTests } = await import('../server/limits.js');
  const { applyKeywordFloor } = await import('../src/lib/api.js');
  ensureDemoNetwork();
  check('a number said in the call is found', numbersIn('He called from +91 98765-43210 and wants ₹50,000').join(), '9876543210');
  check('...also in Tamil digits', numbersIn('௯௮௭௬௫ ௪௩௨௧௦ நம்பர்ல இருந்து').join(), '9876543210');
  check('...but amounts and codes are not numbers', numbersIn('pay 50000 rupees, 1,50,000, OTP 482913').join(), '');
  check('a demo phone sees the demo network', numberSignal('call from 555 001 2345', { demo: true })?.families, 9);
  check("...a real phone doesn't", numberSignal('call from 555 001 2345', {})?.reported, false);

  const race = { ms: 1600, hedgeMs: 5000, attempts: [{ model: 'gemini-3.6-flash', why: 'first', startMs: 0, ms: 1600, outcome: 'won' }], skipped: [] };
  const base = { risk: 'safe', scam_type: 'none', reason: 'Seems fine.', summary: 's', spoken_reply: 'ok', reply_language: 'en', model: 'gemini-3.6-flash', tokens: { in: 1000, out: 100 }, asked: 1, race };
  let v = finishVerdict(base, 'A man called from 555 001 2345 about my electricity bill', { engine: 'audio', viewer: { demo: true } });
  check('a confirmed scam number is never "safe"', `${v.risk}/${v.rules.join()}/${v.spoken_reply === t('en', 'fbSuspicious')}`, 'suspicious/number/true');
  check('...the trace says which rule fired, with the masked number only', `${v.trace.rules.map((r) => `${r.id}:${r.result}`).join()} ${v.trace.rules[1].number.masked}`, 'authority_floor:not_heard,number_network:raised +91 55XXX XX345');
  check("...plus the model's own answer, the race and the cost", `${v.trace.aiRisk} ${v.trace.race.attempts[0].outcome} ${v.trace.costInr.toFixed(4)} ${'race' in v}`, 'safe won 0.2025 false');
  check('the full number never leaves the server', JSON.stringify(v).includes('5550012345'), false);
  v = finishVerdict({ ...base, risk: 'scam' }, 'The police called from 555 001 2345', { engine: 'text', viewer: { demo: true } });
  check('rules with nothing to raise say so', v.trace.rules.map((r) => `${r.id}:${r.result}`).join(), 'authority_floor:no_change,number_network:no_change');
  check('...the authority rule names the word it heard', v.trace.rules[0].heard, 'police');
  v = finishVerdict(base, 'mumble', { engine: 'audio', clear: false });
  check('too little heard: the rules do not run', `${v.risk} ${v.trace.rules.map((r) => r.id).join()}`, 'safe clarity_gate');
  check('cost at the paid price', costInr('gemini-3.5-flash-lite', { in: 1e6, out: 0 }).toFixed(2), '27.00');
  check('...unknown model: no made-up cost', costInr('some-model', { in: 5, out: 5 }), null);
  check('the keyword floor reports what it matched', JSON.stringify(applyKeywordFloor({ risk: 'safe', reason: 'r' }, 'he asked for my OTP and said arrest', 'en', 'voice').kw), '{"score":4,"hits":["otp","arrest"],"applied":true}');

  // Through the route: a paired demo phone's token reaches the number check.
  const keep = { fetch: globalThis.fetch, key: process.env.GEMINI_API_KEY, model: process.env.GEMINI_MODEL };
  process.env.GEMINI_API_KEY = 'test';
  delete process.env.GEMINI_MODEL;
  resetModelHealth();
  resetLimitsForTests();
  const said = { risk: 'safe', scam_type: 'none', reason: 'A normal bill reminder.', summary: 's', spoken_reply: 'Nothing wrong.', reply_language: 'en' };
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(said) }] } }], usageMetadata: { promptTokenCount: 800, candidatesTokenCount: 60 } }),
  });
  const ip = '198.51.100.80';
  const demo = (await api('POST', '/api/partner/demo', { ip })).body;
  const code = (await api('GET', '/api/partner/enroll', { token: demo.token })).body.code;
  const fam = (await api('POST', '/api/family/household', { ip, body: { elderName: 'Lakshmi', memberName: 'Anu', elderLang: 'en', orgCode: code } })).body.token;
  const pc = (await api('POST', '/api/family/pair-code', { token: fam })).body.code;
  const phone = (await api('POST', '/api/device/pair', { ip, body: { code: pc } })).body.token;
  const words = { transcript: 'A man called from 555 001 2345 about my electricity bill', lang: 'en' };
  const paired = await api('POST', '/api/analyze', { ip, token: phone, body: words });
  check('a paired demo phone: a number said is checked against its demo network', `${paired.status} ${paired.body.risk} ${paired.body.trace?.rules[1].result}`, '200 suspicious raised');
  check('...the answer carries the race and the cost', `${paired.body.trace?.race.attempts[0].outcome} ${paired.body.trace?.costInr > 0}`, 'won true');
  const unpaired = await api('POST', '/api/analyze', { ip, body: words });
  check('...an unpaired phone still gets its answer, without demo reports', `${unpaired.status} ${unpaired.body.risk} ${unpaired.body.trace?.rules[1].result}`, '200 safe not_reported');
  check('...and a stale token never blocks a check', (await api('POST', '/api/analyze', { ip, token: 'not-a-real-token', body: words })).status, 200);
  globalThis.fetch = keep.fetch;
  if (keep.key) process.env.GEMINI_API_KEY = keep.key;
  else delete process.env.GEMINI_API_KEY;
  if (keep.model) process.env.GEMINI_MODEL = keep.model;
  resetModelHealth();
  resetLimitsForTests();
}

// ---- Family sign-up by voice: details said out loud, placed into the form ----
{
  const said = "Hi, I'm Priya, my number is 98765 43210. I call my mother Amma, she speaks Tamil, and her number is 98765 01234.";
  const f = (s) => JSON.stringify(readByRules(s).fields);
  check('setup by voice (rules): every field from one sentence', f(said), '{"phone":"9876543210","elderPhone":"9876501234","memberName":"Priya","elderName":"Amma","elderLang":"ta"}');
  check('...whose number: "Appa\'s number" then "mine"', f("Myself Ravi. Appa's number is +91 91234 56789 and mine is 99887 76655. He speaks Kannada."), '{"phone":"9988776655","elderPhone":"9123456789","memberName":"Ravi","elderName":"Appa","elderLang":"kn"}');
  check('...spoken digits and "double four"', readByRules('This is Anu, nine eight seven six five double four three two one, we call her Nani').fields.phone, '9876544321');
  check('...Kannada written down as "Canada"', readByRules('my mother speaks canada').fields.elderLang, 'kn');
  check('...but not a country', readByRules('my son lives in canada').fields.elderLang, undefined);
  check('...the parent\'s language, not the speaker\'s', readByRules('I speak English but Amma speaks only Telugu').fields.elderLang, 'te');
  check('...Tamil-script digits', saidDigits('௯௮௭௬௫ ௪௩௨௧௦'), '9876543210');
  check('phone: +91, 0 and spaces removed', `${normalizePhone('+91 98765-43210')} ${normalizePhone('098765 43210')}`, '9876543210 9876543210');
  check('phone: not a mobile number', `${normalizePhone('12345')}|${normalizePhone('1800 425 3800')}|${normalizePhone('5876543210')}`, '||');

  const ai = (o) => ({ member_name: 'Priya', member_phone: '9876543210', elder_name: 'Amma', elder_language: 'ta', elder_phone: '9876501234', ...o });
  let c = checkAnswer(ai({}), said);
  check('setup by voice (AI): a correct answer is kept, nothing to check', `${JSON.stringify(c.fields)}|${c.unsure.join()}`, '{"phone":"9876543210","elderPhone":"9876501234","memberName":"Priya","elderName":"Amma","elderLang":"ta"}|');
  c = checkAnswer(ai({ elder_phone: '9999999999' }), said);
  check('...a number the AI invented is replaced by the one said, marked to check', `${c.fields.elderPhone} ${c.unsure.join()}`, '9876501234 elderPhone');
  c = checkAnswer(ai({ elder_phone: '9876543210' }), 'I am Priya, 98765 43210, Amma speaks Tamil');
  check('...the parent\'s number can\'t be the member\'s own', `${c.fields.elderPhone} ${c.fields.phone}`, 'undefined 9876543210');
  c = checkAnswer(ai({ elder_language: 'hi' }), said);
  check('...a language the speaker didn\'t name loses to the one they did', `${c.fields.elderLang} ${c.unsure.join()}`, 'ta elderLang');
  c = checkAnswer(ai({ member_name: 'Deepa' }), said);
  check('...a name not in what was said is kept, marked to check', `${c.fields.memberName} ${c.unsure.join()}`, 'Deepa memberName');
  c = checkAnswer(ai({ elder_language: 'unknown' }), "I'm Priya, 98765 43210, my mother is Amma");
  check('...no language said: left for the person', c.fields.elderLang, undefined);

  const keep = { fetch: globalThis.fetch, key: process.env.GEMINI_API_KEY, keys: process.env.GEMINI_API_KEYS, groq: process.env.GROQ_API_KEY };
  delete process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEYS;
  delete process.env.GROQ_API_KEY;
  let out = await setupFill({ text: said });
  check('setup-fill with no AI at all: our rules fill the form', `${out.status} ${out.body.source} ${out.body.fields.phone} ${out.body.fields.elderLang}`, '200 rules 9876543210 ta');
  check('...names and language marked to check', out.body.unsure.join(), 'memberName,elderName,elderLang');
  process.env.GEMINI_API_KEY = 'test';
  const { resetModelHealth } = await import('../server/gemini.js');
  resetModelHealth();
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(ai({ elder_phone: '9000000000' })) }] } }] }) });
  out = await setupFill({ text: said });
  check('setup-fill with the AI: its answer, checked by our rules', `${out.status} ${out.body.source} ${out.body.fields.elderPhone} ${out.body.unsure.join()}`, '200 ai 9876501234 elderPhone');
  check('setup-fill: nothing sent', (await setupFill({})).body.error, 'missing_audio');
  check('setup-fill: too long', (await setupFill({ text: 'x'.repeat(1200) })).status, 413);
  globalThis.fetch = keep.fetch;
  for (const [k, v] of [['GEMINI_API_KEY', keep.key], ['GEMINI_API_KEYS', keep.keys], ['GROQ_API_KEY', keep.groq]]) {
    if (v) process.env[k] = v;
    else delete process.env[k];
  }
  resetModelHealth();
}

// ---- "Hey Saathi": the wake word for voice sign-up ----
check('wake word: "Hey Saathi"', heardWakeWord('Hey Saathi'), true);
check('...as the recogniser may write it', ['hey sathi', 'Hi Sarthi,', 'ok saathy', 'hey second voice'].every((t) => heardWakeWord(t)), true);
check('...not inside another word ("Sathish")', heardWakeWord('my brother Sathish called'), false);
check('...not ordinary speech', heardWakeWord('my mother speaks Tamil'), false);

// ---- "Saathi over": ends a voice sign-up recording, in any of the 13 languages ----
check('stop phrase: "Saathi over"', heardStopPhrase('my number is 98765 43210. Saathi over.'), true);
check('...in other languages', ['saathi bas', 'Sathi ho gaya', 'saathi mudinjathu', 'saathi aytu', 'sathi kazhinju', 'saathi shesh', 'साथी बस', 'saathi zala'].every((t) => heardStopPhrase(t)), true);
check('...a pause or "over" alone doesn\'t stop it', ['she lives over there', 'Hey Saathi, I am Priya', 'my number is'].some((t) => heardStopPhrase(t)), false);
check('...nor a long way after the name', heardStopPhrase('Saathi my mother speaks Tamil and that is over'), false);
check('sign-up text: commands removed', withoutAssistantWords('Hey Saathi, I am Priya, my number is 98765 43210. Saathi over.'), 'I am Priya, my number is 98765 43210.');
check('...in Hindi too', withoutAssistantWords('साथी, मैं प्रिया हूँ। साथी बस'), 'मैं प्रिया हूँ।');
check('..."Saathi" never becomes a name', JSON.stringify(readByRules(withoutAssistantWords('Hey Saathi I call her Amma. Saathi over')).fields.elderName), '"Amma"');

// ---- Protected calls (demo of Second Voice carrying the call from the first ring) ----
{
  const { createCallLink, ring, callState, answerCall, hangUp, resetCallsForTests } = await import('../server/calls.js');
  const { listenTo } = await import('../server/live.js');
  resetCallsForTests();
  const offer = 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\n';
  const member = { household_id: 'hh_call_test' };
  const { code } = createCallLink(member);
  check('call link: a 6-digit code', /^\d{6}$/.test(code), true);
  const err = (fn) => { try { fn(); return 'ok'; } catch (e) { return e.code || e.message; } };
  check('ring: the elder\'s phone is offline', err(() => ring({ code, offer })), 'elder_offline');
  check('ring: an unknown code', err(() => ring({ code: '000000', offer })), 'link_expired');
  const heard = [];
  const off = listenTo('device', 'hh_call_test', (event, data) => heard.push([event, data]));
  check('ring: not a connection description', err(() => ring({ code, offer: '<script>' })), 'bad_offer');
  const { body } = ring({ code, offer, from: 'Inspector <b>Sharma</b>' });
  check('ring: the elder\'s phone rings, with a clean caller name', `${heard[0]?.[0]} ${heard[0]?.[1].from}`, 'call Inspector bSharmab');
  check('...the caller sees it ringing', callState(body.id).status, 'ringing');
  check('answer: only a phone of that household', err(() => answerCall({ household_id: 'hh_other' }, { id: body.id, answer: offer })), 'no_call');
  answerCall({ household_id: 'hh_call_test' }, { id: body.id, answer: offer });
  check('answer: the caller gets the answer', `${callState(body.id).status} ${callState(body.id).answer === offer}`, 'answered true');
  hangUp({ id: body.id });
  check('hang up: both sides told, nothing kept', `${callState(body.id).status} ${callState(body.id).answer} ${heard.some(([e]) => e === 'call-end')}`, 'ended null true');
  const second = ring({ code, offer }).body.id;
  hangUp({ id: second, decline: true }, { household_id: 'hh_call_test' });
  check('decline: the caller hears "declined"', callState(second).status, 'declined');
  off?.();
  resetCallsForTests();
}

// ---------- The real phone line (Twilio): 15-second pieces, caller's voice only ----------
{
  const L = await import('../server/phoneLine.js');
  check('phone line: Indian mobile to E.164', [L.e164('98765 43210'), L.e164('+91 98765-43210'), L.e164('098765 43210'), L.e164('12345')].join(' '), '+919876543210 +919876543210 +919876543210 ');
  // mu-law: 0xFF is silence, 0x00 the loudest negative sample
  const pcm = L.ulawToPcm(Buffer.from([0xff, 0x7f, 0x00, 0x80]));
  check('phone line: mu-law decodes', [...pcm].join(' '), '0 0 -32124 32124');
  const w = L.wav16(new Int16Array(8000), 8000);
  check('phone line: snippets are real WAV files', `${isWav(w)} ${w.length}`, 'true 16044');
  // The buffer never holds more than KEEP_MS, and a snippet is never more than SNIPPET_MS.
  const timing = { RATE: 8000, KEEP_MS: 17000, SNIPPET_MS: 15000 };
  const buf = L.snippetBuffer(timing);
  const loud = new Int16Array(160).fill(4000); // 20 ms of "speech"
  for (let i = 0; i < 50 * 30; i++) buf.push(loud); // 30 s of call audio
  const snip = buf.snippet();
  check('phone line: a piece is 15 s, whatever the call length', (snip.length - 44) / 2 / 8000, 15);
  check('phone line: the speech counter resets after a snippet', buf.heardMs(), 0);
  // Client frames are masked: unmask and read a text frame.
  const payload = Buffer.from('{"event":"stop"}');
  const mask = Buffer.from([1, 2, 3, 4]);
  const masked = Buffer.from(payload.map((b, i) => b ^ mask[i & 3]));
  const { frames } = L.readFrames(Buffer.concat([Buffer.from([0x81, 0x80 | payload.length]), mask, masked, Buffer.from([0x81])]));
  check('phone line: WebSocket frames unmasked, partial frame kept', `${frames.length} ${frames[0].data.toString()}`, '1 {"event":"stop"}');
  // Twilio's signature: any change to the params breaks it.
  const sig = L.twilioSignature('secret', 'https://x.test/api/twilio/voice', { To: '+1555', From: '+91' });
  check('phone line: signature changes with the params', sig !== L.twilioSignature('secret', 'https://x.test/api/twilio/voice', { To: '+1556', From: '+91' }), true);

  // A call: safe, then scam -> the caller hears the goodbye and the call ends, the family
  // gets the summary (no words), the elder gets a call back.
  const sent = [];
  const answers = [
    { clarity: 'clear', risk: 'safe', summary: 'Caller says he is from the bank.' },
    { clarity: 'clear', risk: 'scam', scam_type: 'kyc', reason: 'Asked for an OTP.', summary: 'Caller claiming to be the bank asked for the OTP.', caller_claims: 'SBI officer', caller_language: 'hi', reply_language: 'ta', spoken_reply: 'இது மோசடி.' },
  ];
  const ctxSeen = [];
  const call = { householdId: 'hh_line', lang: 'ta', callSid: 'CA1', elderPhone: '+919876543210', from: '+15550001111', buffer: L.snippetBuffer(timing), closed: false };
  for (let i = 0; i < 50 * 10; i++) call.buffer.push(loud);
  const out = await L.guardLine(call, {
    timing: { FIRST_MS: 1, EVERY_MS: 1, MIN_HEARD_MS: 0 },
    listen: async ({ audio, params }) => {
      ctxSeen.push(params.ctx);
      check('phone line: each check sends at most 15 s', (audio.length - 44) / 2 / 8000 <= 15, true);
      return { status: 200, body: answers.shift() };
    },
    rest: async (path, form) => sent.push([path, form.Twiml]),
    alert: async (a) => sent.push(['alert', a]),
  });
  check('phone line: stops at the scam', `${out.checks} ${out.risk} ${out.acted}`, '2 scam true');
  check('phone line: only the AI\'s one-line note carries over', ctxSeen[1], 'Caller says he is from the bank.');
  check('phone line: the caller hears the fixed Hindi goodbye, then hang-up', sent[0][1].includes(t('hi', 'guardToCaller').slice(0, 10)) && sent[0][1].includes('<Hangup/>') && sent[0][0] === '/Calls/CA1.json', true);
  const al = sent.find(([k]) => k === 'alert')[1];
  check('phone line: the family gets the summary, never the words', `${al.body.transcript === ''} ${al.body.verdict.scam_type} ${al.body.live}`, 'true kyc true');
  check('phone line: the elder is called back in Tamil', sent.some(([p, x]) => p === '/Calls.json' && x.includes('ta-IN') && x.includes('இது மோசடி.')), true);
  check('phone line: nothing of the call is kept after', call.buffer.heardMs() + (call.buffer.snippet() === null ? 0 : 1), 0);

  // A long ordinary call: never more than MAX_SNIPPETS checks.
  let n = 0;
  const long = { householdId: 'hh_line', lang: 'en', callSid: 'CA2', buffer: L.snippetBuffer(timing), closed: false };
  long.buffer.push(loud);
  await L.guardLine(long, {
    timing: { FIRST_MS: 1, EVERY_MS: 1, MIN_HEARD_MS: 0, MAX_SNIPPETS: 8 },
    listen: async () => (n++, long.buffer.push(loud), { status: 200, body: { clarity: 'clear', risk: 'safe', summary: 'Family chat.' } }),
    rest: async () => {},
    alert: async () => {},
  });
  check('phone line: at most 8 pieces per call', n, 8);

  // The webhook: refuses a forged request.
  process.env.TWILIO_ACCOUNT_SID = 'AC' + '0'.repeat(32);
  process.env.TWILIO_AUTH_TOKEN = 'test-token-0123456789';
  const forged = await routeApi('POST', '/api/twilio/voice', { raw: Buffer.from('To=%2B15550001111'), headers: { host: 'x.test', 'x-twilio-signature': 'nope' }, query: new URLSearchParams() });
  check('phone line: a forged webhook is refused', forged.status, 403);
  const params = { To: '+15550001111', From: '+919000000000' };
  const good = await routeApi('POST', '/api/twilio/voice', {
    raw: Buffer.from(new URLSearchParams(params).toString()),
    headers: { host: 'x.test', 'x-forwarded-proto': 'https', 'x-twilio-signature': L.twilioSignature('test-token-0123456789', 'https://x.test/api/twilio/voice', params) },
    query: new URLSearchParams(),
  });
  check('phone line: a signed call with no line set up hears "not set up"', good.audio?.toString().includes('not set up'), true);
  delete process.env.TWILIO_ACCOUNT_SID;
  delete process.env.TWILIO_AUTH_TOKEN;
}

// ---------- Live call status for the family laptop: status only, never words ----------
{
  const { guardStatus } = await import('../server/router.js');
  const { listenTo } = await import('../server/live.js');
  const got = [];
  const off = listenTo('household', 'hh_status', (e, d) => got.push([e, d]));
  guardStatus('hh_status', { phase: 'checking', piece: 2, of: 12, risk: 'scam', transcript: 'give me the OTP', claims: 'SBI' });
  check('live status: the family laptop hears it', got[0]?.[0], 'guard');
  check('live status: only phase, piece, risk (no words)', Object.keys(got[0]?.[1] || {}).sort().join(','), 'at,line,of,phase,piece,risk,sec');
  check('live status: a made-up phase is refused', guardStatus('hh_status', { phase: '<b>' }).status, 400);
  off?.();
}

// ---------- Call screening: Second Voice answers first ----------
{
  const { screenCall, busyLine, connectLine } = await import('../src/lib/screenCall.js');
  const fakeMic = () => {
    let heard = 99999;
    return { status: "ok", heardMs: () => heard, window: () => (new Blob([new Uint8Array(4000)], { type: 'audio/wav' })), stop() {} };
  };
  const run = async (answers, lang = 'ta') => {
    const said = [];
    const phases = [];
    const res = await screenCall({
      say: async (text, l) => said.push([l, text]),
      open: async () => fakeMic(),
      listen: async () => ({ ok: true, body: answers.shift() }),
      lang,
      elderName: 'Amma',
      status: (p) => phases.push(p),
      timing: { WAIT_MS: 5, HEARD_MS: 1, AFTER_MS: 1 },
    });
    return { res, said, phases };
  };
  const scamV = { clarity: 'clear', risk: 'scam', scam_type: 'digital_arrest', caller_claims: 'Mumbai police', caller_language: 'hi', transcript: 'Caller: police, send OTP', summary: 'Fake police asked for OTP.' };
  const a = await run([scamV]);
  check('screening: the caller hears who answers, elder language first then English', `${a.said[0][0]} ${a.said[1][0]} ${a.said[1][1].includes('Second Voice') && a.said[1][1].includes('Amma')}`, 'ta en true');
  check('screening: a scam is caught on the first answer', `${a.res.decision} ${a.res.claims}`, 'scam Mumbai police');
  check('screening: the family laptop is told it is screening', a.phases[0], 'screening');
  const [bye, byeLang] = busyLine(a.res.verdict, 'ta', 'Amma');
  check('screening: the scammer hears "busy, call back later" in Hindi', `${byeLang} ${bye === t('hi', 'screenBusy', { name: 'Amma' })}`, 'hi true');
  const b = await run([{ clarity: 'clear', risk: 'safe', caller_claims: 'grandson Ravi', caller_language: 'ta', transcript: 'Caller: Paati, it is Ravi' }]);
  check('screening: a safe caller is put through', `${b.res.decision} ${connectLine(b.res.verdict)[1]}`, 'safe ta');
  const c = await run([{ clarity: 'clear', risk: 'suspicious', caller_claims: 'SBI', caller_language: 'en', transcript: 'Caller: from SBI' }, scamV]);
  check('screening: suspicious -> one more question, then caught', `${c.said.length} ${c.said[2][1] === t('en', 'screenMore')} ${c.res.decision}`, '3 true scam');
  const d = await run([{ clarity: 'unclear', risk: 'safe', transcript: '' }, { clarity: 'unclear', risk: 'safe', transcript: '' }]);
  check('screening: never clear -> rings, marked "could not tell"', d.res.decision, 'unclear');
}

// ---------- Backup: families and paired phones survive a wiped disk ----------
{
  const { exportSnapshot, importSnapshot } = await import('../server/backup.js');
  const { getDb } = await import('../server/db.js');
  const { DatabaseSync } = await import('node:sqlite');
  const db = getDb();
  db.prepare("INSERT OR REPLACE INTO households (id, created_at, elder_name, elder_lang) VALUES ('hh_bk', 1, 'Amma', 'ta')").run();
  db.prepare("INSERT OR REPLACE INTO kv (k, v) VALUES ('bk_test', 'x')").run();
  const snap = exportSnapshot(db);
  // A brand-new, empty database (what Render starts with after a wipe), with the same tables.
  const schema = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND sql IS NOT NULL AND name NOT LIKE 'sqlite_%'").all().map((r) => r.sql).join(';\n');
  const fresh = new DatabaseSync(':memory:');
  fresh.exec(schema);
  const n = importSnapshot(snap, fresh);
  check('backup: the family comes back after a wipe', fresh.prepare("SELECT elder_name FROM households WHERE id = 'hh_bk'").get()?.elder_name, 'Amma');
  check('backup: settings come back too', `${n > 1} ${fresh.prepare("SELECT v FROM kv WHERE k = 'bk_test'").get()?.v}`, 'true x');
  check('backup: the copy is compressed and small', snap.length < 900 * 1024, true);
  fresh.close();
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
