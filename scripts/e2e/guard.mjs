// Call Guard in a real browser, against the real server and Gemini.
// Chrome's microphone plays a two-voice Hindi call (eval/calls/call-hi-kyc-otp.wav:
// a fake "SBI head office" caller asking for an OTP, an elder answering), as if
// the call were on speakerphone next to the elder's phone.
//   1. A demo family; the elder's phone is connected to it.
//   2. The elder taps "Listen to my call": listening screen, timer, privacy line.
//   3. The scam is heard: the screen turns red with "End the call now".
//   4. The verdict, then "Shall I tell Priya?" → yes → the family gets an alert
//      that says it was heard live, with a summary and no words of the call.
// Run: npm run build && node --env-file=.env server/index.js   (then, in another terminal)
//      node scripts/e2e/guard.mjs
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BASE, OUT, check, failed, launch, tab } from './cdp.mjs';

const WAV = path.resolve(fileURLToPath(new URL('../../eval/calls/call-hi-kyc-otp.wav', import.meta.url)));
const post = (p, body, token) =>
  fetch(`${BASE}${p}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body || {}),
  }).then((r) => r.json());

const browser = await launch({ port: 9342, fakeAudio: WAV });
try {
  // ---- 1. Demo family + the elder's phone connected to it
  const fam = await post('/api/family/demo');
  const { code } = await post('/api/family/pair-code', {}, fam.token);
  const state = () => fetch(`${BASE}/api/family/state`, { headers: { authorization: `Bearer ${fam.token}` } }).then((r) => r.json());
  const alertsBefore = (await state()).alerts.length;

  // The family's phone is open on its dashboard (the live alert goes there).
  const F = await tab(browser, `${BASE}/family`);
  await F.js(`localStorage.setItem('sv.family.token', ${JSON.stringify(fam.token)})`);
  await F.go(`${BASE}/family`);

  const E = await tab(browser, `${BASE}/app?pair=${code}`);
  check('elder phone paired', await E.until(`!!document.querySelector('.paired-check')`));
  await E.click('.done-btn');
  check('home shows "Listen to my call"', await E.until(`!!document.querySelector('.tile.guard')`));
  await E.shot('guard-home');

  // ---- 2. Listening
  await E.click('.tile.guard');
  check('listening screen with a running timer', await E.until(`/\\d:\\d\\d/.test(document.querySelector('.guard-pill')?.textContent||'')`, 20000));
  check('privacy promise is on screen', await E.js(`!!document.querySelector('.guard-private')`));
  check('a Stop button is on screen', await E.js(`!!document.querySelector('.guard-stop')`));
  await E.shot('guard-listening');

  // ---- 3. Scam heard
  const red = await E.until(`!!document.querySelector('.guard-scam')`, 90000);
  check('scam heard: the screen turns red', red, await E.js(`document.querySelector('.guard-pill')?.textContent`));
  check('it says to end the call', await E.js(`!!document.querySelector('.guard-end')?.textContent.trim()`));
  await E.shot('guard-scam');

  // ---- 4. Verdict, consent, family alert
  check('verdict screen after the warning', await E.until(`!!document.querySelector('.result.risk-scam .verdict')`, 90000), await E.js(`document.querySelector('.verdict')?.textContent`));
  // Golden hour: nothing was given away in this call, so "no".
  check('asked whether a code or app already went', await E.until(`!!document.querySelector('[data-ask="shared"] .answer.no')`, 60000));
  await E.click('[data-ask="shared"] .answer.no');
  check('asked whether to tell the family', await E.until(`!!document.querySelector('[data-ask="tell"] .answer.yes')`, 60000));
  await E.click('[data-ask="tell"] .answer.yes');
  check('family alerted', await E.until(`!!document.querySelector('.alert-card.status.ok')`, 20000));
  await E.shot('guard-sent');
  check("family's phone shows the alert live", await F.until(`!!document.querySelector('.urgent')`, 15000));
  await F.shot('guard-family');
  const s = await state();
  const a = s.alerts[0];
  check('family has one new alert', s.alerts.length === alertsBefore + 1);
  check('the alert says it was heard live during the call', /Heard live during the call/.test(a?.summary || ''), a?.summary);
  check('no words of the call are sent to the family', !a?.transcript, a?.transcript);
  check('mic released after the verdict', await E.js(`!document.querySelector('.rec-dot')`));
  check('no golden-hour steps after a "no"', await E.js(`!document.querySelector('.golden-card')`));
  check('the family alert is not marked urgent', a?.moneyAtRisk === false, String(a?.moneyAtRisk));

  const errs = [...(await E.errors()), ...(await F.errors())];
  check('no JavaScript errors', errs.length === 0, errs.join(' | '));
  console.log(`\nScreenshots in ${OUT}`);
  console.log(failed() ? `${failed()} FAILED` : 'ALL CALL GUARD CHECKS PASSED');
} catch (e) {
  console.log('E2E ERROR', e);
  check('no crash', false);
} finally {
  browser.kill();
  process.exit(failed() ? 1 : 0);
}
