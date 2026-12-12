// Pure audio helpers (no browser APIs), so they are unit-tested in Node.
// The recorder (recorder.js) feeds them microphone samples.

export const TARGET_RATE = 16000;

/** Root-mean-square level of a frame of float samples (-1..1). */
export function rms(frame) {
  if (!frame.length) return 0;
  let sum = 0;
  for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i];
  return Math.sqrt(sum / frame.length);
}

/** Downsample by averaging each output window (a simple low-pass filter). */
export function downsample(input, fromRate, toRate = TARGET_RATE) {
  if (fromRate === toRate) return input;
  if (fromRate < toRate) throw new Error('upsampling not supported');
  const ratio = fromRate / toRate;
  const out = new Float32Array(Math.floor(input.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += input[j];
    out[i] = end > start ? sum / (end - start) : 0;
  }
  return out;
}

/** Join recorded chunks into one Float32Array. */
export function concat(chunks) {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Float32Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

/** 16-bit PCM mono WAV file bytes. */
export function encodeWav(samples, sampleRate = TARGET_RATE) {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const str = (off, s) => [...s].forEach((ch, i) => view.setUint8(off + i, ch.charCodeAt(0)));
  str(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  view.setUint32(16, 16, true); // fmt chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  str(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return bytes;
}

/** Samples back out of a 16-bit mono WAV made by encodeWav (44-byte header). */
export function decodeWav16(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sampleRate = view.getUint32(24, true);
  const n = Math.max(0, Math.floor((bytes.byteLength - 44) / 2));
  const samples = new Float32Array(n);
  for (let i = 0; i < n; i++) samples[i] = view.getInt16(44 + i * 2, true) / 0x8000;
  return { samples, sampleRate };
}

/** G.711 mu-law: 8 bits a sample, as on an Indian phone line. Round trip = the loss a call adds. */
export function muLaw(x) {
  const MU = 255;
  const a = Math.min(1, Math.abs(x));
  const q = Math.round((Math.log1p(MU * a) / Math.log1p(MU)) * 127) / 127;
  return Math.sign(x) * (Math.expm1(q * Math.log1p(MU)) / MU);
}

/**
 * The helpline simulator (/ivr): what the AI would hear over a real phone call.
 * 8 kHz (nothing above 4 kHz), the low end cut below ~300 Hz, and 8-bit mu-law,
 * so the same /api/listen is tested on telephone-quality audio, not studio audio.
 */
export function telephoneLine(wav) {
  const { samples, sampleRate } = decodeWav16(wav);
  const narrow = downsample(samples, sampleRate, 8000);
  const out = new Float32Array(narrow.length);
  const a = 0.81; // one-pole high-pass at about 300 Hz, at 8 kHz
  let prevIn = 0;
  let prevOut = 0;
  for (let i = 0; i < narrow.length; i++) {
    prevOut = a * (prevOut + narrow[i] - prevIn);
    prevIn = narrow[i];
    out[i] = muLaw(prevOut);
  }
  return encodeWav(out, 8000);
}

/**
 * Voice-activity detection tuned for elderly speakers: quiet, slow, with pauses.
 * Feed it one level per frame with the elapsed time; it returns an event or null.
 *   'speech'        speech has started (first time only)
 *   'end:ok'        speech then `silenceMs` of quiet, or the hard cap after speech
 *   'end:nospeech'  nothing heard within `maxWaitMs`
 * The noise floor adapts to the room, so a fan or traffic is not "speech".
 */
export function createVad({ silenceMs = 3000, maxWaitMs = 20000, maxTotalMs = 60000, minSpeechMs = 250 } = {}) {
  let floor = null;
  let speechRun = 0;
  let heard = false;
  let lastSpeechAt = 0;
  let lastT = 0;
  let done = false;

  return {
    get heard() {
      return heard;
    },
    threshold() {
      return Math.max(0.012, (floor ?? 0.004) * 3);
    },
    push(level, t) {
      if (done) return null;
      const dt = Math.max(0, t - lastT);
      lastT = t;
      const thr = this.threshold();
      const loud = level > thr;
      if (!loud) {
        // Learn the room's background level only from quiet frames.
        floor = floor === null ? level : floor * 0.95 + level * 0.05;
        speechRun = 0;
      } else {
        speechRun += dt;
        lastSpeechAt = t;
      }
      if (!heard && speechRun >= minSpeechMs) {
        heard = true;
        return 'speech';
      }
      if (heard && t - lastSpeechAt >= silenceMs) {
        done = true;
        return 'end:ok';
      }
      if (!heard && t >= maxWaitMs) {
        done = true;
        return 'end:nospeech';
      }
      if (t >= maxTotalMs) {
        done = true;
        return heard ? 'end:ok' : 'end:nospeech';
      }
      return null;
    },
  };
}
