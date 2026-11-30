// npm run eval: runs the 8 hand-written transcripts (5 scams, 3 legitimate)
// through the real detection call and checks each verdict.
// A legitimate call flagged as "scam" is a prompt bug: fix it before anything else.
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { analyze } from '../server/analyze.js';

if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const cases = JSON.parse(readFileSync(new URL('../eval/cases.json', import.meta.url), 'utf8'));
let passed = 0;

for (const [i, c] of cases.entries()) {
  // Space requests out so the free tier's per-minute limit doesn't skew results.
  if (i) await new Promise((r) => setTimeout(r, 4000));
  const started = Date.now();
  const out = await analyze({ transcript: c.transcript, lang: c.lang });
  const ms = Date.now() - started;
  if (out.status !== 200) {
    console.log(`ERROR  ${c.id}  (${out.status} ${out.body.error})`);
    if (out.body.error === 'not_configured') {
      console.log('\nSet GEMINI_API_KEY in .env to run the eval (free key: https://aistudio.google.com/apikey).');
      process.exit(1);
    }
    continue;
  }
  const v = out.body;
  const ok = c.expect.includes(v.risk);
  if (ok) passed++;
  console.log(`${ok ? 'PASS ' : 'FAIL '}  ${c.id}  -> ${v.risk} [${v.scam_type}] ${ms}ms via ${v.model}`);
  console.log(`        reason: ${v.reason}`);
  console.log(`        reply (${v.reply_language}): ${v.spoken_reply}\n`);
}

console.log(`${passed}/${cases.length} passed`);

// Voice check: synthesise one Tamil reply with Gemini TTS and save it to listen to.
const { tts } = await import('../server/tts.js');
const started = Date.now();
const voice = await tts({ text: 'இது மோசடி. போலீஸ் phone-ல ஒருபோதும் பணம் கேட்க மாட்டாங்க. இப்பவே phone-ஐ வச்சுடுங்க.', lang: 'ta' });
if (voice.audio) {
  writeFileSync('eval/tts-sample-ta.wav', voice.audio);
  console.log(`\nVOICE  OK  ${voice.audio.length} bytes in ${Date.now() - started}ms -> play eval/tts-sample-ta.wav`);
} else {
  console.log(`\nVOICE  FAILED  (${voice.status} ${voice.body.error}); phones without a Tamil voice would be silent`);
}

process.exit(passed === cases.length && voice.audio ? 0 : 1);
