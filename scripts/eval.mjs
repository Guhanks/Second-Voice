// npm run eval: runs every test call through the real Gemini detection and reports
//   - scams missed (rated "safe"): the number that matters most, target 0
//   - scams caught (rated "scam"), and those only rated "be careful"
//   - false alarms (a genuine call rated "scam")
//   - scam type accuracy, time to verdict (median and 90th percentile)
//   - tokens per check, and the cost per check at Google's published prices
// Cases: eval/cases.json (the core 8) + eval/suite.json (34 more, all 13 languages).
// `npm run eval -- --audio` also sends the recorded clips in eval/audio through /api/listen.
// `npm run eval -- --real` runs ONLY real people's recordings in eval/real-audio (never committed),
//   named <case id>--<anonymous speaker>.wav, e.g. scam-ta-digital-arrest--elder01.wav, and
//   writes eval/REAL-VOICES.md. RESULTS.md and the text cases are left alone.
// Writes eval/RESULTS.md. Uses GEMINI_API_KEY from .env.
// The transcripts are written by us and voiced by Gemini TTS: not yet real elders.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { analyze } from '../server/analyze.js';
import { listen } from '../server/listen.js';
import { models, recentUsage } from '../server/gemini.js';
import { LANGS } from '../src/lib/languages.js';
import { toAppWav } from './wav.mjs';

if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

// Google's published paid-tier prices per 1M tokens (https://ai.google.dev/gemini-api/docs/pricing,
// read 8 Dec 2026). 3.6/3.8 Flash are $0.75 in / $3.75 out until 31 Dec 2026; we use the
// higher rate that applies from 1 Jan 2027, so the cost per check stays true after launch.
const PRICE_USD = {
  'gemini-3.6-flash': { in: 1.5, out: 7.5 },
  'gemini-3.8-flash': { in: 1.5, out: 7.5 },
  'gemini-3.5-flash-lite': { in: 0.3, out: 2.5 },
};
const INR_PER_USD = 90; // a round, conservative rate
// Priced as if the first model answered every check, which is what a paid key does.
// (On the free tier slow or busy models hand over to cheaper ones; pricing those
// would understate the real cost.)
const PRIMARY = PRICE_USD[models()[0]] ? models()[0] : 'gemini-3.6-flash';
const GAP_MS = 4500; // space calls out so the free tier's per-minute limit doesn't skew results

const load = (f) => JSON.parse(readFileSync(new URL(`../eval/${f}`, import.meta.url), 'utf8'));
const cases = [...load('cases.json'), ...(existsSync('eval/suite.json') ? load('suite.json') : [])];
const isScam = (c) => c.id.startsWith('scam');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (xs, p) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};

async function run(label, items, call) {
  const rows = [];
  for (const [i, c] of items.entries()) {
    if (i) await sleep(GAP_MS);
    const usedBefore = recentUsage().length;
    const t0 = Date.now();
    let out = await call(c);
    if (out.status === 429 || out.status === 503) {
      await sleep(20000); // free-tier minute limit or a busy model: wait once and retry
      out = await call(c);
    }
    const ms = Date.now() - t0;
    if (out.body?.error === 'not_configured') {
      console.log('\nSet GEMINI_API_KEY in .env to run the eval (free key: https://aistudio.google.com/apikey).');
      process.exit(1);
    }
    const usage = recentUsage().slice(usedBefore).filter((u) => u.input || u.output).pop();
    const v = out.status === 200 ? out.body : null;
    const row = { c, v, ms, usage, error: v ? null : `${out.status} ${out.body?.error}` };
    row.ok = v ? c.expect.includes(v.risk) : false;
    rows.push(row);
    console.log(
      v
        ? `${row.ok ? 'PASS' : 'FAIL'}  ${label} ${c.id} -> ${v.risk} [${v.scam_type}] ${ms}ms via ${v.model}${usage ? ` · ${usage.input}+${usage.output} tokens` : ''}`
        : `ERROR ${label} ${c.id} (${row.error})`,
    );
  }
  return rows;
}

function summarise(rows) {
  const done = rows.filter((r) => r.v);
  const scams = done.filter((r) => isScam(r.c));
  const legit = done.filter((r) => !isScam(r.c));
  const typed = scams.filter((r) => r.c.type);
  const p = PRICE_USD[PRIMARY];
  const costs = done
    .filter((r) => r.usage)
    .map((r) => ((r.usage.input * p.in + r.usage.output * p.out) / 1e6) * INR_PER_USD);
  const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  return {
    total: rows.length,
    errors: rows.length - done.length,
    passed: done.filter((r) => r.ok).length,
    scams: scams.length,
    missed: scams.filter((r) => r.v.risk === 'safe').length,
    caught: scams.filter((r) => r.v.risk === 'scam').length,
    careful: scams.filter((r) => r.v.risk === 'suspicious').length,
    legit: legit.length,
    falseAlarms: legit.filter((r) => r.v.risk === 'scam').length,
    typeRight: typed.filter((r) => r.v.scam_type === r.c.type).length,
    typed: typed.length,
    p50: pct(done.map((r) => r.ms), 50),
    p90: pct(done.map((r) => r.ms), 90),
    inTokens: avg(done.filter((r) => r.usage).map((r) => r.usage.input)),
    outTokens: avg(done.filter((r) => r.usage).map((r) => r.usage.output)),
    rupees: avg(costs),
    languages: new Set(done.map((r) => r.c.lang)).size,
  };
}

const s1 = (n) => (n == null ? '–' : (n / 1000).toFixed(1));
function section(title, s, rows) {
  const lines = [
    `## ${title}`,
    '',
    `| | |`,
    `|---|---|`,
    `| Cases | ${s.total - s.errors} checked (${s.scams} scams, ${s.legit} genuine calls), ${s.languages} languages${s.errors ? `; ${s.errors} more not answered because the free tier was busy (re-run later)` : ''} |`,
    `| **Scams missed** (rated "safe") | **${s.missed} of ${s.scams}** |`,
    `| Scams rated "scam" | ${s.caught} of ${s.scams} (the other ${s.careful} were told "be careful") |`,
    `| **False alarms** (genuine call rated "scam") | **${s.falseAlarms} of ${s.legit}** |`,
    `| Scam type right | ${s.typeRight} of ${s.typed} |`,
    `| Passed as expected | ${s.passed} of ${s.total - s.errors} |`,
    `| Time to verdict | ${s1(s.p50)} s median, ${s1(s.p90)} s at the 90th percentile (includes network) |`,
    `| Tokens per check | ${Math.round(s.inTokens || 0)} in, ${Math.round(s.outTokens || 0)} out (incl. thinking) |`,
    `| **Cost per check** | **₹${s.rupees == null ? '–' : s.rupees.toFixed(3)}** on ${PRIMARY} at the paid price from 1 Jan 2027 (free tier today) |`,
    '',
    '<details><summary>Every case</summary>',
    '',
    '| Case | Language | Expected | Got | Type | Time |',
    '|---|---|---|---|---|---|',
    ...rows.map(
      (r) =>
        `| ${r.ok ? '✅' : r.v ? '❌' : '⚠️'} ${r.c.id} | ${LANGS[r.c.lang]?.name || r.c.lang} | ${r.c.expect.join(' / ')} | ${r.v ? r.v.risk : r.error} | ${r.v?.scam_type || ''} | ${s1(r.ms)} s |`,
    ),
    '',
    '</details>',
    '',
  ];
  return lines.join('\n');
}

if (process.argv.includes('--real')) {
  const DIR = 'eval/real-audio';
  const byId = Object.fromEntries(cases.map((c) => [c.id, c]));
  const files = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.toLowerCase().endsWith('.wav')) : [];
  const clips = [];
  for (const f of files) {
    const [caseId, speaker] = f.replace(/\.wav$/i, '').split('--');
    const base = byId[caseId];
    if (!base || !speaker) {
      console.log(`SKIP  ${f}: name it <case id>--<speaker>.wav with a case id from eval/cases.json or suite.json`);
      continue;
    }
    try {
      clips.push({ ...base, id: `${caseId}--${speaker}`, audio: toAppWav(readFileSync(`${DIR}/${f}`)) });
    } catch (e) {
      console.log(`SKIP  ${f}: ${e.message}`);
    }
  }
  if (!clips.length) {
    console.log(`No usable recordings in ${DIR}/ (WAV files named like scam-ta-digital-arrest--elder01.wav).`);
    process.exit(1);
  }
  console.log(`Real voices: ${clips.length} clips\n`);
  const rows = await run('real', clips, (c) => listen({ audio: c.audio, params: { mode: 'describe' } }));
  const speakers = new Set(clips.map((c) => c.id.split('--')[1].replace(/-.*$/, ''))).size;
  writeFileSync(
    'eval/REAL-VOICES.md',
    [
      '# Second Voice: real older speakers',
      '',
      `Run ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC with \`npm run eval -- --real\`.`,
      '',
      `${clips.length} recordings by ${speakers} real older ${speakers === 1 ? 'person' : 'people'}, who agreed to be recorded and were told`,
      "the clips go to Google's free Gemini tier. They retold our test scenarios in their own words: no real names,",
      'numbers or bank details. The recordings are not in this repository; only these results are.',
      'Each clip is converted to the 16 kHz mono audio the app itself sends.',
      '',
      section('Real voices through /api/listen', summarise(rows), rows),
    ].join('\n'),
  );
  const s = summarise(rows);
  console.log(`\nReal voices: scams missed ${s.missed}/${s.scams} · false alarms ${s.falseAlarms}/${s.legit}\nWrote eval/REAL-VOICES.md`);
  process.exit(0);
}

console.log(`Text eval: ${cases.length} cases\n`);
const textRows = await run('text', cases, (c) => analyze({ transcript: c.transcript, lang: c.lang }));
const text = summarise(textRows);

let audioPart = '';
let audioSummary = null;
if (process.argv.includes('--audio') && existsSync('eval/audio')) {
  const byId = Object.fromEntries(cases.map((c) => [c.id, c]));
  const clips = readdirSync('eval/audio')
    .filter((f) => f.endsWith('.wav'))
    .map((f) => ({ f, base: byId[f.replace(/(-noisy)?\.wav$/, '')] }))
    .filter((x) => x.base)
    .map(({ f, base }) => ({ ...base, id: f.replace('.wav', ''), file: `eval/audio/${f}` }));
  console.log(`\nAudio eval: ${clips.length} clips\n`);
  const audioRows = await run('audio', clips, (c) => listen({ audio: readFileSync(c.file), params: { mode: 'describe' } }));
  audioSummary = summarise(audioRows);
  audioPart = section('Voice clips through /api/listen (speech recognition + verdict in one call)', audioSummary, audioRows);
}

const md = [
  '# Second Voice: evaluation results',
  '',
  `Run ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC with \`npm run eval${audioPart ? ' -- --audio' : ''}\`.`,
  '',
  '**Read this honestly:** the call descriptions were written by us (not yet reviewed by native speakers) and the',
  'voice clips are Gemini TTS acting as a worried elder, half of them with background noise added. Real elderly',
  'voices are the next test. "Be careful" counts as protecting the elder: they are told to hang up and check.',
  '',
  section('Call descriptions (text)', text, textRows),
  audioPart,
  '## How cost is worked out',
  '',
  `Tokens come from Gemini's own \`usageMetadata\` for each call. Prices: Google's published paid tier per 1M tokens`,
  `(gemini-3.6-flash: $1.50 input / $7.50 output from 1 Jan 2027; $0.75 / $3.75 until then), at ₹${INR_PER_USD} per US$.`,
  `Every check is priced as if ${PRIMARY} answered it, as on a paid key: on the free tier busy models hand over to`,
  'cheaper ones, and pricing those would understate the cost. Audio input is priced at the text rate here; if Google',
  'charges more for audio, the voice figure is higher. A slow answer can also start a second, hedged request.',
  '',
].join('\n');
writeFileSync('eval/RESULTS.md', md);
// A small summary for the public impact page ("How we test"): numbers only.
const brief = (x) => x && {
  cases: x.total - x.errors, scams: x.scams, missed: x.missed, caught: x.caught, careful: x.careful,
  legit: x.legit, falseAlarms: x.falseAlarms, languages: x.languages, medianSeconds: x.p50 && Math.round(x.p50 / 100) / 10,
  rupeesPerCheck: x.rupees && Math.round(x.rupees * 1000) / 1000,
};
writeFileSync(
  'public/eval-summary.json',
  JSON.stringify({ runAt: new Date().toISOString(), text: brief(text), audio: audioSummary ? brief(audioSummary) : null }, null, 1),
);

console.log(`\nText: ${text.passed}/${text.total - text.errors} as expected · scams missed ${text.missed}/${text.scams} · false alarms ${text.falseAlarms}/${text.legit} · ₹${text.rupees?.toFixed(3)} per check`);
console.log('Wrote eval/RESULTS.md');
process.exit(text.missed === 0 && text.falseAlarms === 0 ? 0 : 1);
