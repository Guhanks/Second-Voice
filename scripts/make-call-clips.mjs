// npm run make-calls [-- id1 id2 ...]: build two-voice phone calls for testing
// Call Guard without a real scammer. Each turn of eval/calls.json is voiced by
// Gemini TTS: the CALLER through a telephone filter (300–3400 Hz, quieter, as if
// coming out of a phone's loudspeaker) and the ELDER as a worried older speaker
// close to the microphone. Writes eval/calls/<id>.wav (16 kHz mono) with a little
// room noise. Uses GEMINI_API_KEY from .env. Synthetic voices: not real calls.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { synthesize } from '../server/tts.js';
import { downsample, encodeWav, TARGET_RATE } from '../src/lib/audio.js';
import { parseWav } from './wav.mjs';

if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const VOICE = {
  caller: { voice: 'Charon', style: 'confident, fast and pushy, like an official in a hurry' },
  elder: { voice: 'Vindemiatrix', style: 'worried and a little out of breath, speaking slowly' },
};
// Genuine calls sound like ordinary calls, so a calm tone can't give the answer away either way.
const CALM = {
  caller: { voice: 'Charon', style: 'warm, calm and unhurried, an ordinary everyday phone call' },
  elder: { voice: 'Vindemiatrix', style: 'relaxed and friendly, speaking slowly' },
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** One-pole filters, applied twice each: a cheap telephone band (300–3400 Hz). */
function telephone(x, rate) {
  const hp = (input, fc) => {
    const a = 1 / (1 + (2 * Math.PI * fc) / rate);
    const out = new Float32Array(input.length);
    let prevIn = 0;
    let prevOut = 0;
    for (let i = 0; i < input.length; i++) {
      prevOut = a * (prevOut + input[i] - prevIn);
      prevIn = input[i];
      out[i] = prevOut;
    }
    return out;
  };
  const lp = (input, fc) => {
    const dt = 1 / rate;
    const rc = 1 / (2 * Math.PI * fc);
    const a = dt / (rc + dt);
    const out = new Float32Array(input.length);
    let y = 0;
    for (let i = 0; i < input.length; i++) out[i] = y += a * (input[i] - y);
    return out;
  };
  let y = hp(hp(x, 300), 300);
  y = lp(lp(y, 3400), 3400);
  for (let i = 0; i < y.length; i++) y[i] = Math.max(-1, Math.min(1, y[i] * 1.6)); // a little crunch, like a small speaker
  return y;
}

async function voice(text, who, voices = VOICE) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const out = await synthesize(text, voices[who]);
    if (out.audio) {
      const { rate, samples } = parseWav(out.audio);
      const pcm = downsample(samples, rate, TARGET_RATE);
      return who === 'caller' ? telephone(pcm, TARGET_RATE).map((v) => v * 0.55) : pcm;
    }
    if (out.status !== 429) throw new Error(`${out.status} ${out.body?.error}`);
    console.log('  free tier busy, waiting 40 s…');
    await sleep(40000);
  }
  throw new Error('rate limited');
}

const only = process.argv.slice(2);
const calls = JSON.parse(readFileSync('eval/calls.json', 'utf8')).filter((c) =>
  only.length ? only.includes(c.id) : !existsSync(`eval/calls/${c.id}.wav`),
);
mkdirSync('eval/calls', { recursive: true });
for (const c of calls) {
  try {
    const parts = [new Float32Array(TARGET_RATE)]; // 1 s of room before the first word
    for (const [who, text] of c.turns) {
      parts.push(await voice(text, who, c.expect.includes('scam') ? VOICE : CALM));
      parts.push(new Float32Array(Math.round(TARGET_RATE * 0.6))); // a short pause between turns
      await sleep(3000);
    }
    parts.push(new Float32Array(TARGET_RATE * 3));
    const total = parts.reduce((n, p) => n + p.length, 0);
    const mix = new Float32Array(total);
    let off = 0;
    for (const p of parts) {
      mix.set(p, off);
      off += p.length;
    }
    let seed = 7;
    for (let i = 0; i < mix.length; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      mix[i] += ((seed / 0x7fffffff) * 2 - 1) * 0.004; // faint room hiss
    }
    writeFileSync(`eval/calls/${c.id}.wav`, encodeWav(mix, TARGET_RATE));
    console.log(`made  eval/calls/${c.id}.wav  ${(total / TARGET_RATE).toFixed(1)} s`);
  } catch (err) {
    console.log(`FAILED  ${c.id}  (${err.message})`);
  }
}
