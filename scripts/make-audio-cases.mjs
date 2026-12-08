// npm run make-audio [-- id1 id2 ...]: voice the eval transcripts as a worried,
// slow speaker with Gemini TTS, so the audio path (/api/listen) can be tested
// without a human. Writes eval/audio/<id>.wav and a noisy copy <id>-noisy.wav
// (background hum + hiss at ~10 dB SNR, like a TV or fan in the room).
// Uses GEMINI_API_KEY from .env. Real elderly recordings are still the real test.
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { synthesize } from '../server/tts.js';
import { encodeWav, rms } from '../src/lib/audio.js';
import { parseWav } from './wav.mjs';

if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

function pad(samples, rate, beforeS, afterS) {
  const out = new Float32Array(samples.length + Math.round((beforeS + afterS) * rate));
  out.set(samples, Math.round(beforeS * rate));
  return out;
}

function addNoise(samples, rate, snrDb = 10) {
  const sig = rms(samples) || 0.05;
  const target = sig / 10 ** (snrDb / 20);
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const hum = Math.sin((2 * Math.PI * 100 * i) / rate) * 0.6 + Math.sin((2 * Math.PI * 300 * i) / rate) * 0.3;
    out[i] = Math.max(-1, Math.min(1, samples[i] + target * (0.7 * rnd() + 0.5 * hum)));
  }
  return out;
}

const STYLE = 'worried and a little out of breath, speaking slowly, with small hesitations and pauses';

// The default set voiced for the audio eval (one or two per language family; each gets a noisy copy).
const AUDIO_SET = [
  'scam-ta-digital-arrest', 'scam-hi-cbi-video', 'legit-en-bank-txn-check',
  'scam-te-kyc-otp', 'scam-ml-digital-arrest', 'legit-gu-fd', 'scam-ur-grandson', 'legit-ta-lic',
];
const only = process.argv.slice(2);
const all = ['eval/cases.json', 'eval/suite.json'].filter(existsSync).flatMap((f) => JSON.parse(readFileSync(f, 'utf8')));
const cases = all.filter((c) => (only.length ? only.includes(c.id) : !existsSync(`eval/audio/${c.id}.wav`) && AUDIO_SET.includes(c.id)));
mkdirSync('eval/audio', { recursive: true });
for (const c of cases) {
  const out = await synthesize(c.transcript, { style: STYLE, voice: 'Vindemiatrix' });
  if (!out.audio) {
    console.log(`FAILED  ${c.id}  (${out.status} ${out.body?.error})`);
    continue;
  }
  const { rate, samples } = parseWav(out.audio);
  const clean = pad(samples, rate, 1, 4); // silence before, and 4 s after so the mic stops
  writeFileSync(`eval/audio/${c.id}.wav`, encodeWav(clean, rate));
  writeFileSync(`eval/audio/${c.id}-noisy.wav`, encodeWav(addNoise(clean, rate), rate));
  console.log(`made  eval/audio/${c.id}.wav (+ -noisy)  ${(samples.length / rate).toFixed(1)} s of speech`);
}
