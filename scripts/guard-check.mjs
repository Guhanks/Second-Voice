// npm run guard-check: play each call in eval/calls/*.wav through Call Guard the
// way the phone does it: the first check 7 s into the call, then 8 s after each
// answer comes back, each time sending the last 20 s of audio plus the notes from
// the previous answer. Reports how many seconds into the call each scam was
// caught, and that genuine calls were left alone. Writes eval/GUARD.md.
// Uses GEMINI_API_KEY from .env. The calls are Gemini voices, not real calls.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { listen } from '../server/listen.js';
import { recentUsage } from '../server/gemini.js';
import { encodeWav, TARGET_RATE } from '../src/lib/audio.js';
import { parseWav } from './wav.mjs';
import { GUARD } from '../src/lib/callGuard.js';

if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
// The phone's own timing (src/lib/callGuard.js).
const FIRST_S = GUARD.FIRST_MS / 1000;
const EVERY_S = GUARD.EVERY_MS / 1000;
const WINDOW_S = GUARD.SNIPPET_MS / 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const meta = Object.fromEntries(JSON.parse(readFileSync('eval/calls.json', 'utf8')).map((c) => [c.id, c]));
const files = existsSync('eval/calls') ? readdirSync('eval/calls').filter((f) => f.endsWith('.wav')) : [];
if (!files.length) {
  console.log('No calls yet: run `npm run make-calls` first.');
  process.exit(1);
}

const rows = [];
for (const f of files) {
  const id = f.replace('.wav', '');
  const c = meta[id];
  if (!c) continue;
  const { rate, samples } = parseWav(readFileSync(`eval/calls/${f}`));
  if (rate !== TARGET_RATE) throw new Error(`${f}: expected 16 kHz`);
  const length = samples.length / rate;
  let at = FIRST_S;
  let notes = '';
  let final = null;
  const checks = [];
  while (at <= length + 0.01) {
    const from = Math.max(0, Math.round((at - WINDOW_S) * rate));
    const wav = Buffer.from(encodeWav(samples.subarray(from, Math.round(at * rate)), rate));
    const used = recentUsage().length;
    const t0 = Date.now();
    let out = await listen({ audio: wav, params: { mode: 'callguard', lang: c.lang, ctx: notes } });
    if (out.status === 429 || out.status === 503) {
      await sleep(20000);
      out = await listen({ audio: wav, params: { mode: 'callguard', lang: c.lang, ctx: notes } });
    }
    const ms = Date.now() - t0;
    const usage = recentUsage().slice(used).filter((u) => u.input || u.output).pop();
    if (out.status !== 200) {
      checks.push({ at, ms, error: `${out.status} ${out.body?.error}` });
      console.log(`  ${id} @${at.toFixed(0)}s  ERROR ${out.status} ${out.body?.error}`);
    } else {
      const v = out.body;
      checks.push({ at, ms, risk: v.risk, clarity: v.clarity, usage });
      console.log(
        `  ${id} @${at.toFixed(0)}s  ${v.clarity} ${v.risk} [${v.scam_type}] caller=${v.caller_language} "${v.caller_claims}" wants "${v.caller_wants}"  ${ms} ms`,
      );
      if (v.summary) notes = v.summary;
      if (v.clarity === 'clear') final = v;
      if (v.risk === 'scam') break;
    }
    at += ms / 1000 + EVERY_S; // the phone waits for the answer, then EVERY_S more
    await sleep(1500);
  }
  const caughtAt = final?.risk === 'scam' ? checks.at(-1).at + checks.at(-1).ms / 1000 : null;
  const ok = final ? c.expect.includes(final.risk) : false;
  rows.push({ id, c, length, final, checks, caughtAt, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${id}: ${final ? final.risk : 'no verdict'}${caughtAt ? `, warned ${caughtAt.toFixed(1)} s into a ${length.toFixed(0)} s call` : ''}\n`);
}

const scams = rows.filter((r) => r.c.expect.includes('scam'));
const legit = rows.filter((r) => !r.c.expect.includes('scam'));
const md = [
  '# Call Guard: live-call test',
  '',
  `Run ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC with \`npm run guard-check\`.`,
  '',
  'Each call is two Gemini voices: the caller through a telephone filter (as if from a phone loudspeaker) and a worried',
  `elder close to the microphone. They are played through Call Guard with the phone's own timing: first check ${FIRST_S} s in,`,
  `then ${EVERY_S} s after each answer, each check sending the last ${WINDOW_S} s of audio and the notes from the previous answer.`,
  '**Synthetic calls, not real scammers or real elders.**',
  '',
  `| | |`,
  `|---|---|`,
  `| Scam calls caught | **${scams.filter((r) => r.caughtAt).length} of ${scams.length}** |`,
  `| Genuine calls told off (false alarm) | **${legit.filter((r) => r.final?.risk === 'scam').length} of ${legit.length}** |`,
  `| Seconds into the call when the warning started | ${scams.filter((r) => r.caughtAt).map((r) => `${r.caughtAt.toFixed(0)} s`).join(', ') || '–'} |`,
  '',
  '| Call | Length | Verdict | Warned at | Checks |',
  '|---|---|---|---|---|',
  ...rows.map(
    (r) =>
      `| ${r.ok ? '✅' : '❌'} ${r.id} | ${r.length.toFixed(0)} s | ${r.final?.risk || '–'} ${r.final?.scam_type ? `(${r.final.scam_type})` : ''} | ${r.caughtAt ? `${r.caughtAt.toFixed(1)} s` : '–'} | ${r.checks.map((k) => `${k.at.toFixed(0)}s→${k.risk || 'err'}`).join(', ')} |`,
  ),
  '',
].join('\n');
writeFileSync('eval/GUARD.md', md);
console.log('Wrote eval/GUARD.md');
process.exit(rows.every((r) => r.ok) ? 0 : 1);
