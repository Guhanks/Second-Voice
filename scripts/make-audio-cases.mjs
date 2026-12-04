// npm run make-audio [-- id1 id2 ...]: voice the eval transcripts as a worried,
// slow speaker with Gemini TTS, so the audio path (/api/listen) can be tested
// without a human. Writes eval/audio/<id>.wav and a noisy copy <id>-noisy.wav
// (background hum + hiss at ~10 dB SNR, like a TV or fan in the room).
// Uses GEMINI_API_KEY from .env. Real elderly recordings are still the real test.
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { synthesize } from '../server/tts.js';
import { encodeWav, rms } from '../src/lib/audio.js';

if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

/** Minimal WAV reader for 16-bit PCM mono (what Gemini TTS returns). */
function parseWav(buf) {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw new Error('not a WAV');
  let off = 12;
  let rate = 24000;
  let channels = 1;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (id === 'fmt ') {
      channels = buf.readUInt16LE(off + 10);
      rate = buf.readUInt32LE(off + 12);
    } else if (id === 'data') {
      const n = Math.floor(Math.min(size, buf.length - off - 8) / 2 / channels);
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) out[i] = buf.readInt16LE(off + 8 + i * 2 * channels) / 0x8000;
      return { rate, samples: out };
    }
    off += 8 + size + (size % 2);
  }
  throw new Error('no data chunk');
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

const only = process.argv.slice(2);
const cases = JSON.parse(readFileSync('eval/cases.json', 'utf8')).filter((c) => !only.length || only.includes(c.id));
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
