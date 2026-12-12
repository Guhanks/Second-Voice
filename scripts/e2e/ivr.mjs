// Feature-phone helpline simulator (/ivr), against the real server and real Gemini.
//   1. A demo partner opens its console; a Tamil family enrolls through its link.
//   2. The helpline page "calls" as that elder. Chrome's microphone plays a Tamil
//      "digital arrest" WAV; the page cuts it to 8 kHz phone audio before the AI hears it.
//   3. Keypad: 1 = "I already gave a code" (golden hour), 1 = "tell my family".
//   4. The family's alert is urgent and marked "called the helpline"; the partner's
//      console shows the helpline call live. No JavaScript errors.
// Run: npm run build && node --env-file=.env server/index.js   (then, in another terminal)
//      node scripts/e2e/ivr.mjs
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BASE, OUT, check, failed, launch, sleep, tab } from './cdp.mjs';

const WAV = path.resolve(fileURLToPath(new URL('../../eval/audio/scam-ta-digital-arrest.wav', import.meta.url)));
const browser = await launch({ port: 9343, fakeAudio: WAV });
const logHas = (text) => `[...document.querySelectorAll('.ivr-log li')].some(l=>l.textContent.includes(${JSON.stringify(text)}))`;

try {
  // ---- 1. Demo partner, and a family enrolled through its link
  const P = await tab(browser, `${BASE}/partner`, { mobile: false });
  await P.until(`!!document.querySelector('.p-onboard h1')`);
  await P.clickText('button', 'See a demo partner');
  check('demo partner overview', await P.until(`document.querySelectorAll('.p-tile').length===6`, 30000));
  check('the console offers "Test the phone helpline"', await P.js(`!!document.querySelector('a[href="/ivr"]')`));
  const ptoken = await P.js(`localStorage.getItem('sv.partner.token')`);
  const auth = { authorization: `Bearer ${ptoken}` };
  const orgCode = (await fetch(`${BASE}/api/partner/enroll`, { headers: auth }).then((r) => r.json())).code;
  const fam = await fetch(`${BASE}/api/family/household`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ elderName: 'Appa', memberName: 'Priya', elderLang: 'ta', orgCode }),
  }).then((r) => r.json());
  check('a Tamil family enrolled through the partner link', !!fam.token);
  // Priya's phone has the family app open (as in the stage demo), so the alert reaches her live.
  const F = await tab(browser, `${BASE}/family`);
  await F.js(`localStorage.setItem('sv.family.token', ${JSON.stringify(fam.token)})`);
  await F.go(`${BASE}/family`);
  check("the family app is open on Priya's phone", await F.until(`document.body.innerText.includes('Appa')`, 15000));

  // ---- 2. The helpline call
  const I = await tab(browser, `${BASE}/ivr`, { mobile: false });
  check('helpline page: the newest elder is the caller', await I.until(`(document.querySelector('.ivr-caller select')?.selectedOptions[0]?.textContent||'').includes('Appa')`, 15000));
  check('it says plainly that it is a simulator', await I.js(`document.querySelector('.ivr-badge').textContent.includes('not a real number')`));
  await I.shot('ivr-idle');
  await I.click('.ivr-call');
  check('ringing, then connected', await I.until(`document.querySelector('.ivr-lcd').classList.contains('listening')`, 60000));
  check('the voice goes to the AI as 8 kHz phone audio', await I.until(logHas('8 kHz, 8-bit mu-law'), 90000));
  check('a verdict comes back over the "call"', await I.until(logHas('Verdict'), 120000), await I.js(`[...document.querySelectorAll('.ivr-log li')].map(l=>l.textContent).join(' | ')`));
  await I.shot('ivr-verdict');
  const scam = await I.js(logHas('SCAM'));

  // ---- 3. Keypad answers
  if (scam) {
    check('golden-hour question asked, answered on the keypad', await I.until(`document.querySelector('.ivr-lcd').classList.contains('ask')`, 60000));
    await I.click('.ivr-key[aria-label="Key 1"]');
    check('...counted as money at risk', await I.until(logHas('Money at risk'), 10000));
    await sleep(500);
  }
  check('asked whether to tell the family', await I.until(`document.querySelector('.ivr-lcd').classList.contains('ask')`, 60000));
  await I.click('.ivr-key[aria-label="Key 1"]');
  check('family alerted from the helpline', await I.until(logHas('Family alerted'), 20000), await I.js(`[...document.querySelectorAll('.ivr-log li')].map(l=>l.textContent).join(' | ')`));
  if (scam) check('golden-hour steps on the phone screen', await I.until(`document.querySelector('.ivr-lcd').classList.contains('steps')`, 30000));
  await I.shot('ivr-steps');
  check('the call ends by itself', await I.until(`document.querySelector('.ivr-lcd-title')?.textContent==='Call ended'`, 90000));

  // ---- 4. What the family and the partner got
  const state = await fetch(`${BASE}/api/family/state`, { headers: { authorization: `Bearer ${fam.token}` } }).then((r) => r.json());
  const a = state.alerts[0];
  check('the family alert says "called the helpline"', a?.helpline === true, JSON.stringify({ helpline: a?.helpline, live: a?.live }));
  if (scam) check('...and is urgent: money at risk', a?.moneyAtRisk === true);
  if (scam) check("Priya's phone shows it live, as money at risk", await F.until(`!!document.querySelector('.urgent.money')`, 15000));
  await F.shot('ivr-family');
  await sleep(1500);
  check('partner feed shows the helpline call', await P.until(`[...document.querySelectorAll('.p-feed li')].slice(0,3).some(li=>li.textContent.includes('phone helpline'))`, 20000));
  await P.shot('ivr-partner');

  const errs = [...(await P.errors()), ...(await I.errors())];
  check('no JavaScript errors', errs.length === 0, errs.join(' | '));
  console.log(`\nScreenshots in ${OUT}`);
  console.log(failed() ? `${failed()} FAILED` : 'ALL HELPLINE CHECKS PASSED');
} catch (e) {
  console.log('E2E ERROR', e);
  check('no crash', false);
} finally {
  browser.kill();
  process.exit(failed() ? 1 : 0);
}
