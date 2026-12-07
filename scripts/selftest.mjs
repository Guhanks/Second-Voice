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

// Language detection
for (const c of cases) check(`detect ${c.id}`, detectLanguage(c.transcript, 'en'), c.lang);
check('latin text keeps the locked language', detectLanguage('police called about parcel', 'ta'), 'ta');
check('urdu', detectLanguage('کیا فون کرنے والے نے پیسے مانگے', 'hi'), 'ur');
check('assamese', detectLanguage('ফোন কৰা মানুহজনে টকা বিচাৰিছিল', 'bn'), 'as');
check('punjabi', detectLanguage('ਪੁਲਿਸ ਨੇ ਫ਼ੋਨ ਕੀਤਾ', 'en'), 'pa');

// Spoken yes / no
for (const [said, want] of [
  ['yes', 'yes'], ['ஆமா', 'yes'], ['இல்லை', 'no'], ["don't tell her", 'no'], ['हाँ जी', 'yes'], ['नहीं', 'no'],
  ['হয়', 'yes'], ['নহয়', 'no'], ['ok sari', 'yes'], ['ہاں', 'yes'], ['ਹਾਂਜੀ', 'yes'], ['ନା', 'no'], ['hmm what', null],
  // consent safety: ordinary speech that merely contains a yes word is NOT a yes
  ['क्या हो गया?', null], ['जी?', null], ['okay wait', 'no'], ['बताओ मत', 'no'], ['tell her', 'yes'],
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
const api = (method, path, { body, token, query } = {}) =>
  routeApi(method, path, {
    body,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    query: new URLSearchParams(query || {}),
    ip: '1.2.3.4',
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
  JSON.stringify(['alertsAnswered', 'alertsSent', 'byLanguage', 'byRisk', 'checks', 'familyMembers', 'households', 'medianReplyMinutes', 'medianVerdictSeconds', 'since']));
check('push key is served (generated, no config)', ((await api('GET', '/api/push/key')).body.publicKey || '').length > 80, true);
check('unknown API path is 404', (await api('GET', '/api/nope')).status, 404);
let limited = 0;
for (let i = 0; i < 12; i++) if ((await api('POST', '/api/family/join', { body: { code: 'XXXXXXXX', name: 'x' } })).status === 429) limited++;
check('sign-up endpoints are rate limited', limited > 0, true);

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
check('transcribe without key', (await transcribe({ audio: 'AAAA', mime: 'audio/webm' })).body.error, 'not_configured');
check('transcribe empty', (await transcribe({})).status, 400);
check('transcribe bad mime', (await transcribe({ audio: 'AAAA', mime: 'text/html' })).body.error, 'bad_mime');
check('replies without token', (await replies(new URLSearchParams())).body.error, 'not_configured');
check('reply audio without token', (await replyAudio(new URLSearchParams('id=1'))).body.error, 'not_configured');
check('replies is GET only', (await routeApi('POST', '/api/replies', {})).status, 405);
check('unknown api route', (await routeApi('GET', '/api/nope')).status, 404);
Object.assign(process.env, saved);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
