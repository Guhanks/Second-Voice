// npm run listen-check [file.wav ...]: send recorded voice to the /api/listen
// logic directly and print what Gemini heard. Uses GEMINI_API_KEY from .env.
// With no arguments it uses eval/tts-sample-ta.wav (made by `npm run eval`).
import { readFileSync, existsSync } from 'node:fs';
import { listen } from '../server/listen.js';

if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const args = process.argv.slice(2);
const files = args.filter((a) => a.endsWith('.wav'));
const mode = args.includes('--yesno') ? 'yesno' : 'describe';
const hint = (args.find((a) => a.startsWith('--lang=')) || '').slice(7) || undefined;
if (!files.length) files.push('eval/tts-sample-ta.wav');

for (const f of files) {
  const audio = readFileSync(f);
  const started = Date.now();
  const out = await listen({ audio, params: { mode, lang: hint, q: 'Shall I tell Priya?' } });
  const ms = Date.now() - started;
  if (out.status !== 200) {
    console.log(`ERROR  ${f}  (${out.status} ${out.body.error})  ${ms}ms`);
    continue;
  }
  const v = out.body;
  console.log(`\n${f}  ${ms}ms via ${v.model}`);
  console.log(`  heard (${v.language}): ${v.transcript}`);
  if (mode === 'yesno') console.log(`  answer: ${v.answer}`);
  else {
    console.log(`  clarity: ${v.clarity}   verdict: ${v.risk} [${v.scam_type}]`);
    console.log(`  reply (${v.reply_language}): ${v.spoken_reply}`);
  }
}
