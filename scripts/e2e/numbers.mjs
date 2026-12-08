// Scam Number Network in a real browser: one family flags a number, a partner
// sees it live, everyone who checks it is warned. No AI calls needed.
//   1. A demo partner (laptop) opens the Scam Radar: reported numbers, masked.
//   2. A demo family enrolled with that partner checks +91 55500 12345 (the demo
//      network's number): "reported by 9 families".
//   3. The family flags the number that called their parent, from an alert.
//   4. The partner's console shows it live; the Radar lists it as "yours".
// Run: npm run build && node --env-file=.env server/index.js   (then, in another terminal)
//      node scripts/e2e/numbers.mjs
import { BASE, OUT, check, failed, launch, sleep, tab } from './cdp.mjs';

const post = (p, body, token) =>
  fetch(`${BASE}${p}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body || {}),
  }).then((r) => r.json());
const setInput = (sel, value) =>
  `(()=>{const e=document.querySelector(${JSON.stringify(sel)}); const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; set.call(e, ${JSON.stringify(value)}); e.dispatchEvent(new Event('input',{bubbles:true})); return true})()`;

const browser = await launch({ port: 9343 });
try {
  // ---- 1. Partner (laptop)
  const P = await tab(browser, `${BASE}/partner`, { mobile: false });
  await P.clickText('button', 'See a demo partner');
  await P.until(`document.querySelectorAll('.p-tile').length===5`, 30000);
  check('overview: scams stopped during the call', await P.js(`document.body.innerText.includes('stopped during the call')`));
  const ptoken = await P.js(`localStorage.getItem('sv.partner.token')`);
  const { code: orgCode } = await fetch(`${BASE}/api/partner/enroll`, { headers: { authorization: `Bearer ${ptoken}` } }).then((r) => r.json());
  await P.clickText('.p-side nav button', 'Scam Radar');
  check('radar: Scam Number Network table', await P.until(`document.querySelectorAll('.p-numbers tbody tr').length >= 10`));
  check('numbers are masked', await P.js(`[...document.querySelectorAll('.p-numbers tbody td.mono')].every(td=>/^\\+91 \\d\\dXXX XX\\d{3}$/.test(td.textContent))`));
  await P.js(setInput('.p-numbers .num-row input', '+91 55500 12345'));
  await P.click('.p-numbers .num-row button');
  check('partner checks a number: reported by 9 families', await P.until(`(document.querySelector('.p-numbers .num-result.danger')||{}).textContent?.includes('9 families')`));
  await P.shot('numbers-partner-radar');

  // ---- 2. A family enrolled with this partner checks a number
  const fam = await post('/api/family/demo', { orgCode });
  const F = await tab(browser, `${BASE}/family`);
  await F.js(`localStorage.setItem('sv.family.token', ${JSON.stringify(fam.token)})`);
  await F.go(`${BASE}/family`);
  check('family home: "Is this number a scam?"', await F.until(`document.body.textContent.includes('Is this number a scam?')`));
  await F.js(setInput('.num-row input', '05550012345'));
  await F.click('.num-row button');
  check('family is warned: reported by 9 families, digital arrest', await F.until(`(document.querySelector('.num-result.danger')||{}).textContent?.includes('9 families')`));
  await F.shot('numbers-family-check');
  await F.js(setInput('.num-row input', '+91 91234 56780'));
  await F.click('.num-row button');
  check('an unknown number: "no reports yet" (not "safe")', await F.until(`(document.querySelector('.num-result.clear')||{}).textContent?.includes('No reports yet')`));

  // ---- 3. Flag the number from an alert
  const state = await fetch(`${BASE}/api/family/state`, { headers: { authorization: `Bearer ${fam.token}` } }).then((r) => r.json());
  const scamAlert = state.alerts.find((a) => a.risk === 'scam');
  await F.go(`${BASE}/family/alert/${scamAlert.id}`);
  check('alert page: flag the number for every family', await F.until(`document.body.innerText.includes('Flag the number for every family')`));
  await F.js(setInput('#scam-number', '+91 98123 45678'));
  await F.click('.num-form button[type=submit]');
  check('flagged: confirmation with the masked number', await F.until(`(document.querySelector('.num-result.flagged')||{}).textContent?.includes('+91 98XXX XX678')`));
  check('links to the government\'s Chakshu reporting', await F.js(`!!document.querySelector('.num-result.flagged a[href*="sancharsaathi.gov.in"]')`));
  await F.shot('numbers-family-flagged');

  // ---- 4. The partner sees it live
  check('partner: live notice of the flagged number', await P.until(`(document.querySelector('.p-live')||{}).textContent?.includes('flagged a scam number')`, 15000), await P.js(`document.querySelector('.p-live')?.textContent`));
  await sleep(1200);
  check('radar lists it as reported by one of yours', await P.until(`[...document.querySelectorAll('.p-numbers tbody tr')].some(r=>r.textContent.includes('+91 98XXX XX678') && r.cells[3].textContent==='1')`, 15000));
  await P.shot('numbers-partner-live');
  check('the full number never appears on the partner screen', !(await P.js(`document.body.innerText.includes('98123')`)));

  const errs = [...(await P.errors()), ...(await F.errors())];
  check('no JavaScript errors', errs.length === 0, errs.join(' | '));
  console.log(`\nScreenshots in ${OUT}`);
  console.log(failed() ? `${failed()} FAILED` : 'ALL NUMBER NETWORK CHECKS PASSED');
} catch (e) {
  console.log('E2E ERROR', e);
  check('no crash', false);
} finally {
  browser.kill();
  process.exit(failed() ? 1 : 0);
}
