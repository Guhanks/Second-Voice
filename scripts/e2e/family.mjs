// Two-sided test: the Family app and the elder's phone, against the real server.
// Family onboarding -> QR pairing -> elder scam check (demo case, long-press) -> consent
// -> live alert on the family phone -> complaint draft (1930 stays disabled) -> family
// reply spoken on the elder phone -> daily check-in -> story (needs the Gemini key).
// Run: npm run build && node --env-file=.env server/index.js   (then, in another terminal)
//      node scripts/e2e/family.mjs
import { BASE, OUT, check, failed, launch, sleep, tab } from './cdp.mjs';

const browser = await launch({ port: 9336 });
const T = (url, opts) => tab(browser, url, opts);

try {
  // ---- Landing
  const L = await T(`${BASE}/`);
  check('landing page renders', await L.until(`!!document.querySelector('.lp-hero h1')`));
  await L.shot('landing');
  L.close();

  // ---- Family onboarding
  const F = await T(`${BASE}/family`);
  check('family welcome', await F.until(`!!document.querySelector('.hero-f')`));
  await F.shot('fam-welcome');
  await F.clickText('button', 'Set up for my parent');
  await F.until(`!!document.querySelector('form.card-f')`);
  const inputs = await F.js(`document.querySelectorAll('form.card-f input').length`);
  await F.js(`(()=>{const v=['Priya','98765 43210','Appa','98765 01234']; const ins=[...document.querySelectorAll('form.card-f input')]; const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; ins.forEach((e,i)=>{set.call(e,v[i]); e.dispatchEvent(new Event('input',{bubbles:true}))}); const s=document.querySelector('form.card-f select'); const ss=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set; ss.call(s,'ta'); s.dispatchEvent(new Event('change',{bubbles:true})); return true})()`);
  await F.shot('fam-form');
  await F.click('form.card-f button[type=submit]');
  check('household created, QR shown', await F.until(`!!document.querySelector('.qr-box img') && !!document.querySelector('.pair-code')`), `${inputs} inputs`);
  const code = await F.js(`document.querySelector('.pair-code').textContent.trim()`);
  check('pair code looks right', /^[2-9A-HJ-NP-Z]{6}$/.test(code), code);
  await F.shot('fam-connect-qr');

  // ---- Elder phone scans the QR
  const E = await T(`${BASE}/app?pair=${code}`);
  check('elder phone paired from QR link', await E.until(`!!document.querySelector('.paired-check')`));
  await E.shot('elder-paired');
  await E.click('.done-btn');
  check('elder home shows "protected by Priya" (in Tamil)', await E.until(`(document.querySelector('.protected')||{}).textContent?.includes('Priya')`));
  check('elder home has check-in, call and stories tiles', await E.js(`['.tile.checkin','.tile.call','.tile.stories'].every(s=>document.querySelector(s))`));
  await E.shot('elder-home');

  // Family side notices the phone
  check('family app sees the phone connect', await F.until(`document.body.textContent.includes('phone is connected')`, 12000));
  check('moves on to alerts step', await F.until(`document.body.textContent.includes('Get alerts on this phone')`, 8000));
  await F.clickText('button', 'Go to my dashboard');
  check('family dashboard', await F.until(`!!document.querySelector('.elder-hero')`));
  await F.shot('fam-dashboard-empty');

  // ---- Elder: scam check (demo case, long-press on a presenter phone), says yes to telling Priya
  await E.go(`${BASE}/app?presenter=1`);
  await E.js(`(()=>{const b=document.querySelector('.big-btn'); b.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true})); return true})()`);
  await sleep(1700);
  await E.js(`document.querySelector('.big-btn').dispatchEvent(new PointerEvent('pointerup',{bubbles:true}))`);
  check('elder gets the Tamil scam verdict', await E.until(`(document.querySelector('.verdict')||{}).textContent==='மோசடி!'`, 40000));
  // Golden hour: "did you already give them a code or install an app?" Yes: money at risk.
  check('golden hour: asked whether a code or app already went', await E.until(`!!document.querySelector('[data-ask="shared"] .answer.yes')`, 60000));
  await E.shot('elder-golden-question');
  await E.click('[data-ask="shared"] .answer.yes');
  check('consent asked', await E.until(`!!document.querySelector('[data-ask="tell"] .answer.yes')`, 60000));
  await E.shot('elder-consent');
  await E.click('[data-ask="tell"] .answer.yes');
  check('elder: alert delivered (live to family)', await E.until(`!!document.querySelector('.alert-card.status.ok')`, 20000));
  check('elder: four golden-hour steps on screen', await E.until(`document.querySelectorAll('.golden-card li').length===4`, 30000));
  check('...the family is named, and 1930 is in the steps', await E.js(`(()=>{const t=document.querySelector('.golden-card').textContent; return t.includes('Priya') && t.includes('1930')})()`));
  await E.shot('elder-sent');

  // ---- Family: live alert arrives
  check('family: live toast / banner for the alert', await F.until(`!!document.querySelector('.urgent')`, 15000));
  check('...it says money may be at risk', await F.until(`!!document.querySelector('.urgent.money') && document.querySelector('.urgent.money').textContent.includes('money may be at risk')`, 8000));
  await F.shot('fam-alert-banner');
  await F.click('.urgent');
  check('family: alert detail opens', await F.until(`!!document.querySelector('.risk-hero')`, 8000));
  check('family: the money-at-risk steps are on top', await F.until(`document.querySelectorAll('.money-risk li').length===3`, 8000));
  check('alert shows the elder’s own Tamil words', await F.until(`(document.querySelector('.quote')||{}).textContent?.includes('போலீஸ்')`, 8000));
  check('1930 call button does not dial in the demo', await F.js(`[...document.querySelectorAll('button')].some(b=>b.textContent.includes('does not dial') && b.disabled)`));
  // Golden hour: the complaint is written without anyone asking for it.
  check('1930 complaint draft ready by itself, marked URGENT', await F.until(`(document.querySelector('.report-text')||{}).textContent?.startsWith('URGENT')`, 8000));
  await F.shot('fam-alert-detail');

  // Family replies; elder hears it
  await F.js(`document.querySelector('.chip').click()`);
  check('family reply sent', await F.until(`document.body.textContent.includes('hearing it now') || document.body.textContent.includes('will hear it')`, 8000));
  // Shown once the check has finished speaking (the golden-hour steps take a little while).
  check('elder phone shows the family message', await E.until(`!!document.querySelector('.family-message')`, 60000));
  await E.shot('elder-family-message');
  await E.click('.family-message');
  await E.click('.done-btn');

  // ---- Elder: daily check-in by button
  await E.until(`!!document.querySelector('.tile.checkin')`, 15000);
  await E.click('.tile.checkin');
  check('check-in question with three big answers', await E.until(`document.querySelectorAll('.choice').length===3`, 20000));
  await E.shot('elder-checkin');
  await E.click('.choice.well');
  check('elder home shows "checked in"', await E.until(`!!document.querySelector('.tile.done')`, 40000));
  await F.go(`${BASE}/family`);
  check('family sees today’s check-in', await F.until(`document.body.textContent.includes('Feeling well')`, 10000));
  await F.shot('fam-dashboard');

  // ---- Stories (needs the Gemini key; generated once, then cached)
  await E.click('.tile.stories');
  const storyOk = await E.until(`!!document.querySelector('.story-title')`, 50000);
  check('story time: a story in Tamil', storyOk && (await E.js(`/[\\u0B80-\\u0BFF]/.test(document.querySelector('.story-text')?.textContent||'')`)), await E.js(`document.querySelector('.story-title')?.textContent||document.querySelector('.caption')?.textContent`));
  await E.shot('elder-story');
  await E.click('.corner-btn');

  // ---- Settings & guide render
  await F.go(`${BASE}/family/settings`);
  check('settings render', await F.until(`document.body.textContent.includes('Your voice for Appa')`));
  await F.shot('fam-settings');
  await F.go(`${BASE}/family/library`);
  check('scam guide renders', await F.until(`document.querySelectorAll('.lib-card').length===8`));
  const I = await T(`${BASE}/impact`);
  check('impact page renders', await I.until(`!!document.querySelector('.lp-numbers')`, 8000));
  await I.shot('impact');

  // ---- The elder's home says where their words go, before anything is recorded
  check('elder home: "sent to Google\u2019s AI" notice', await E.until(`(document.querySelector('.ai-notice')||{}).textContent?.includes('Google')`, 8000));
  await E.shot('elder-home-notice');

  // ---- Delete everything: the family's data goes, and the elder's phone is told live
  const errsBefore = [...(await F.errors()), ...(await E.errors())];
  const famToken = await F.js(`localStorage.getItem('sv.family.token')`);
  await F.go(`${BASE}/family/settings`);
  const found = await F.until(`[...document.querySelectorAll('button')].some(b=>b.textContent.includes('Delete everything'))`);
  const clicked = await F.clickText('button', 'Delete everything');
  check(
    'delete asks first, and says it is for every member',
    await F.until(`document.body.textContent.includes('every member')`, 5000),
    `found=${found} clicked=${clicked} path=${await F.js('location.pathname')} page="${await F.js(`document.body.innerText.slice(0,120).replace(/\\s+/g,' ')`)}"`,
  );
  await F.shot('fam-delete-confirm');
  await F.click('#delete-everything');
  check('after deleting, the family app starts again', await F.until(`!document.querySelector('.f-nav') && document.body.textContent.includes('demo family')`, 10000));
  check("the elder's phone is unpaired live", await E.until(`!!document.querySelector('.connect-link')`, 15000));
  check('the old sign-in no longer works', (await fetch(`${BASE}/api/family/state`, { headers: { authorization: `Bearer ${famToken}` } })).status === 401);

  const errs = [...errsBefore, ...(await F.errors()), ...(await E.errors())];
  check('no JavaScript errors', errs.length === 0, errs.join(' | '));
  console.log(`
Screenshots in ${OUT}`);
  console.log(failed() ? `${failed()} FAILED` : 'ALL TWO-SIDED CHECKS PASSED');
} catch (e) {
  console.log('E2E ERROR', e);
  check('no crash', false);
} finally {
  browser.kill();
  process.exit(failed() ? 1 : 0);
}
