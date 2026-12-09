// Tiny Chrome DevTools Protocol driver for the browser tests (no Puppeteer needed).
// Needs Google Chrome installed (set CHROME=/path/to/chrome if it isn't found) and
// the app running: `npm run build && node --env-file=.env server/index.js`.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const BASE = process.env.BASE || 'http://localhost:3000';
export const OUT = process.env.E2E_OUT || path.join(os.tmpdir(), 'second-voice-e2e');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CHROME =
  process.env.CHROME ||
  {
    win32: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  }[process.platform] ||
  'google-chrome';

let failures = 0;
export const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
  if (!ok) failures++;
};
export const failed = () => failures;

/** Start headless Chrome. `fakeAudio`: a WAV file the "microphone" plays. */
export async function launch({ port = 9340, fakeAudio } = {}) {
  mkdirSync(OUT, { recursive: true });
  const args = [
    '--headless=new', '--disable-gpu', '--no-first-run', `--remote-debugging-port=${port}`,
    `--user-data-dir=${path.join(OUT, `chrome-${port}-${Date.now()}`)}`, '--autoplay-policy=no-user-gesture-required',
    '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--window-size=1280,900', 'about:blank',
  ];
  if (fakeAudio) args.push(`--use-file-for-fake-audio-capture=${fakeAudio}%noloop`);
  const proc = spawn(CHROME, args);
  for (let i = 0; i < 40; i++) {
    await sleep(300);
    if (await fetch(`http://127.0.0.1:${port}/json/version`).then(() => true).catch(() => false)) break;
  }
  return { port, kill: () => proc.kill() };
}

/** Open a tab. `mobile`: a phone-sized viewport; otherwise a laptop screen. */
export async function tab(browser, url, { mobile = true } = {}) {
  const t = await fetch(`http://127.0.0.1:${browser.port}/json/new?about:blank`, { method: 'PUT' }).then((r) => r.json());
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pending = new Map();
  const blocked = []; // Content-Security-Policy violations, from the browser's log
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.method === 'Log.entryAdded' && /Content Security Policy/i.test(d.params?.entry?.text || ''))
      blocked.push(`CSP: ${d.params.entry.text.slice(0, 200)}`);
    if (d.id && pending.has(d.id)) {
      pending.get(d.id)(d.result);
      pending.delete(d.id);
    }
  };
  const cmd = (method, params = {}) =>
    new Promise((res) => {
      const i = ++id;
      pending.set(i, res);
      ws.send(JSON.stringify({ id: i, method, params }));
    });
  await cmd('Page.enable');
  await cmd('Runtime.enable');
  await cmd('Log.enable');
  await cmd(
    'Emulation.setDeviceMetricsOverride',
    mobile ? { width: 412, height: 880, deviceScaleFactor: 1, mobile: true } : { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false },
  );
  const js = async (expr) => (await cmd('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }))?.result?.value;
  const go = async (u) => {
    await cmd('Page.navigate', { url: u });
    await sleep(1800);
    await js(
      `window.__errs=[];addEventListener('error',e=>__errs.push(e.message));addEventListener('unhandledrejection',e=>__errs.push(String(e.reason)))`,
    );
  };
  const shot = async (name) => {
    const r = await cmd('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(r.data, 'base64'));
  };
  const until = async (expr, ms = 20000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (await js(expr)) return true;
      await sleep(300);
    }
    return false;
  };
  const click = (sel) => js(`(()=>{const e=document.querySelector(${JSON.stringify(sel)}); if(!e) return false; e.click(); return true})()`);
  const clickText = (sel, text) =>
    js(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(sel)})].find(x=>x.textContent.includes(${JSON.stringify(text)})); if(!e) return false; e.click(); return true})()`);
  const errors = async () => [...((await js('window.__errs')) || []), ...blocked];
  if (url) await go(url);
  return { cmd, js, go, shot, until, click, clickText, errors, close: () => ws.close() };
}
