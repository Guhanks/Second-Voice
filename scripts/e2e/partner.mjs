// Three screens, one safety network: the Partner console (laptop), the Family app
// (son/daughter's phone) and the elder's phone, against the real server.
//   1. A demo partner (a made-up co-operative bank) opens its console.
//   2. A family enrolls through the partner's link, then connects the elder's phone.
//   3. The elder asks out loud (Chrome's microphone plays a Tamil "police scam" WAV;
//      real Gemini when GEMINI_API_KEY is set), says yes to telling family.
//   4. The partner's console updates live: a new digital-arrest call, a family alerted.
//   5. The elder checks in; the partner's roster shows it. No words ever reach the partner.
// Run: npm run build && node --env-file=.env server/index.js   (then, in another terminal)
//      node scripts/e2e/partner.mjs
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BASE, OUT, check, failed, launch, sleep, tab } from './cdp.mjs';

const WAV = path.resolve(fileURLToPath(new URL('../../eval/audio/scam-ta-digital-arrest.wav', import.meta.url)));
const browser = await launch({ port: 9341, fakeAudio: WAV });

// Calls flagged (scam or "be careful") on the partner's radar.
const flaggedCount = async (token) =>
  (await fetch(`${BASE}/api/partner/radar`, { headers: { authorization: `Bearer ${token}` } }).then((x) => x.json())).flagged;

try {
  // ---- 1. Partner console (laptop)
  const P = await tab(browser, `${BASE}/partner`, { mobile: false });
  check('partner sign-up page', await P.until(`!!document.querySelector('.p-onboard h1')`));
  await P.shot('partner-onboarding');
  await P.clickText('button', 'See a demo partner');
  check('demo partner overview: 6 headline tiles', await P.until(`document.querySelectorAll('.p-tile').length===6`, 30000));
  check('golden hour: a "Money at risk" tile with a count', await P.js(`[...document.querySelectorAll('.p-tile')].some(t=>t.textContent.includes('Money at risk') && /[1-9]/.test(t.textContent))`));
  await P.shot('partner-overview');
  check('40 elders enrolled', await P.js(`document.querySelector('.p-tile .p-tile-value').textContent.trim()==='40'`));
  check('30-day trend chart drawn', await P.js(`document.querySelectorAll('.p-chart svg path').length > 20`));
  await P.shot('partner-overview');
  const ptoken = await P.js(`localStorage.getItem('sv.partner.token')`);
  const before = await flaggedCount(ptoken);

  await P.clickText('.p-side nav button', 'Scam Radar');
  check('radar: digital arrest flagged as rising', await P.until(`(document.querySelector('.p-rising')||{}).textContent?.includes('Digital arrest')`));
  check('radar: ready warning for customers', await P.js(`document.querySelector('.p-warning').textContent.includes('Second Voice')`));
  await P.shot('partner-radar');
  await P.clickText('.p-side nav button', 'Elders');
  check('roster: families who share status (needs help first)', await P.until(`document.querySelectorAll('.p-table tbody tr').length===35`));
  await P.shot('partner-roster');
  await P.clickText('.p-side nav button', 'Impact report');
  check('impact report', await P.until(`!!document.querySelector('.p-report-nums')`));
  await P.shot('partner-report');
  await P.clickText('.p-side nav button', 'Enroll families');
  check('enrollment QR and code', await P.until(`!!document.querySelector('.qr-box img') && /^[2-9A-HJ-NP-Z]{8}$/.test(document.querySelector('.pair-code')?.textContent||'')`));
  await P.shot('partner-enroll');
  const orgCode = await P.js(`document.querySelector('.pair-code').textContent.trim()`);
  await P.clickText('.p-side nav button', 'Overview');

  // ---- 2. Family enrolls through the partner's link
  const F = await tab(browser, `${BASE}/family?org=${orgCode}`);
  check('family sees "offered free by" the partner', await F.until(`(document.querySelector('.partner-banner')||{}).textContent?.includes('Demo Co-operative Bank')`));
  await F.shot('family-enroll-welcome');
  await F.clickText('button', 'Set up for my parent');
  await F.until(`!!document.querySelector('form.card-f')`);
  await F.js(`(()=>{const v=['Priya','98765 43210','Appa','98765 01234']; const ins=[...document.querySelectorAll('form.card-f input:not([type=checkbox])')]; const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; ins.forEach((e,i)=>{set.call(e,v[i]); e.dispatchEvent(new Event('input',{bubbles:true}))}); const s=document.querySelector('form.card-f select'); const ss=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set; ss.call(s,'ta'); s.dispatchEvent(new Event('change',{bubbles:true})); return true})()`);
  check('consent to share status is shown and on by default', await F.js(`document.querySelector('.share-consent input').checked`));
  await F.shot('family-enroll-form');
  await F.click('form.card-f button[type=submit]');
  check('household created, phone QR shown', await F.until(`!!document.querySelector('.pair-code')`));
  const pairCode = await F.js(`document.querySelector('.pair-code').textContent.trim()`);

  // ---- 3. The elder's phone
  const E = await tab(browser, `${BASE}/app?pair=${pairCode}`);
  check('elder phone paired', await E.until(`!!document.querySelector('.paired-check')`));
  await E.click('.done-btn');
  check('elder home shows the partner', await E.until(`(document.querySelector('.partner-line')||{}).textContent==='Demo Co-operative Bank'`));
  await E.shot('elder-home-partner');
  await F.until(`document.body.textContent.includes('Get alerts on this phone')`, 12000);
  await F.clickText('button', 'Go to my dashboard');
  check('family dashboard says "offered by"', await F.until(`document.body.textContent.includes('Offered by Demo Co-operative Bank')`));

  // The elder taps the big button and speaks (the WAV plays as the microphone).
  await E.click('.big-btn');
  check('elder gets a verdict by voice', await E.until(`!!document.querySelector('.verdict')`, 120000), await E.js(`document.querySelector('.verdict')?.textContent`));
  // A scam verdict first asks whether a code or app already went (golden hour): "no" here.
  await E.until(`!!document.querySelector('[data-ask="shared"] .answer.no, [data-ask="tell"] .answer.yes')`, 60000);
  if (await E.js(`!!document.querySelector('[data-ask="shared"]')`)) await E.click('[data-ask="shared"] .answer.no');
  check('elder is asked whether to tell Priya', await E.until(`!!document.querySelector('[data-ask="tell"] .answer.yes')`, 60000));
  await E.click('[data-ask="tell"] .answer.yes');
  check('family alerted', await E.until(`!!document.querySelector('.alert-card.status.ok')`, 20000));
  await E.shot('elder-sent');

  // ---- 4. The partner's console updated live
  check('partner console: live notice', await P.until(`!!document.querySelector('.p-live')`, 15000), await P.js(`document.querySelector('.p-live')?.textContent`));
  await P.shot('partner-live');
  // Gemini picks the scam type from what it hears (this clip mentions a parcel too), so count any flagged call.
  check('partner radar counts one more flagged call', (await flaggedCount(ptoken)) === before + 1);
  check('partner feed shows the newest check in Tamil', await P.until(`(document.querySelector('.p-feed li')||{}).textContent?.includes('Tamil')`, 8000));
  check('family got the alert too', await F.until(`!!document.querySelector('.urgent')`, 15000));

  // ---- 5. Check-in reaches the roster; no words reach the partner
  await E.click('.done-btn');
  await E.until(`!!document.querySelector('.tile.checkin')`, 20000);
  await E.click('.tile.checkin');
  await E.until(`document.querySelectorAll('.choice').length===3`, 30000);
  await E.click('.choice.well');
  await E.until(`!!document.querySelector('.tile.done')`, 40000);
  await sleep(800);
  await P.clickText('.p-side nav button', 'Elders');
  // Appa still has an open scam alert, which outranks the check-in in the status column.
  check('roster shows Appa checked in today', await P.until(`[...document.querySelectorAll('.p-table tbody tr')].some(r=>r.textContent.includes('Appa') && r.cells[2].textContent.startsWith('Today'))`));
  const all = await P.js(`document.body.innerText`);
  check('partner console never shows the call words or family details', !/போலீஸ்|Priya|98765/.test(all));

  // ---- 6. A scam is rising: the partner warns every enrolled elder, out loud, in their language
  await E.click('.family-message'); // clear any message still on the elder's screen
  await P.clickText('.p-side nav button', 'Scam Radar');
  await P.until(`[...document.querySelectorAll('.p-rising button')].some(b=>b.textContent.includes('Warn my elders'))`);
  await P.clickText('.p-rising button', 'Warn my elders');
  check('partner: warning sent to its elders', await P.until(`!!document.querySelector('.p-sent')`, 10000), await P.js(`document.querySelector('.p-sent')?.textContent`));
  await P.shot('partner-warned');
  check(
    "elder's phone shows the bank's warning, in Tamil",
    await E.until(`(document.querySelector('.family-message')||{}).textContent?.includes('Demo Co-operative Bank') && /[\u0B80-\u0BFF]/.test(document.querySelector('.fm-text').textContent)`, 15000),
    await E.js(`document.querySelector('.fm-text')?.textContent?.slice(0, 80)`),
  );
  await E.shot('elder-warning');
  check('family is told the warning was sent', await F.until(`document.body.textContent.includes('A warning from Demo Co-operative Bank')`, 10000));

  const errs = [...(await P.errors()), ...(await F.errors()), ...(await E.errors())];
  check('no JavaScript errors', errs.length === 0, errs.join(' | '));
  console.log(`\nScreenshots in ${OUT}`);
  console.log(failed() ? `${failed()} FAILED` : 'ALL THREE-SIDED CHECKS PASSED');
} catch (e) {
  console.log('E2E ERROR', e);
  check('no crash', false);
} finally {
  browser.kill();
  process.exit(failed() ? 1 : 0);
}
