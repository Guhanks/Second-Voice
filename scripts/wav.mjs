// Turn a WAV from any recorder (44.1/48 kHz, stereo, 16/24-bit or float) into what the
// elder's phone sends: 16 kHz mono 16-bit WAV (src/lib/audio.js). Used by
// `npm run eval -- --real` so real voices are tested exactly as the app hears them.
import { downsample, encodeWav, TARGET_RATE } from '../src/lib/audio.js';

export function toAppWav(buf) {
  if (buf.length < 12 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('not a WAV file (save the recording as .wav)');
  }
  let fmt = null;
  let data = null;
  for (let off = 12; off + 8 <= buf.length; ) {
    const id = buf.toString('ascii', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    const body = off + 8;
    if (id === 'fmt ') {
      let format = buf.readUInt16LE(body);
      if (format === 0xfffe && size >= 26) format = buf.readUInt16LE(body + 24); // WAVE_FORMAT_EXTENSIBLE
      fmt = { format, channels: buf.readUInt16LE(body + 2), rate: buf.readUInt32LE(body + 4), bits: buf.readUInt16LE(body + 14) };
    } else if (id === 'data') {
      data = buf.subarray(body, Math.min(buf.length, body + size));
    }
    off = body + size + (size % 2);
  }
  if (!fmt || !data) throw new Error('WAV has no audio data');
  const { format, channels, rate, bits } = fmt;
  const bytes = bits / 8;
  const read =
    format === 1 && bits === 16 ? (o) => data.readInt16LE(o) / 32768
    : format === 1 && bits === 24 ? (o) => data.readIntLE(o, 3) / 8388608
    : format === 1 && bits === 32 ? (o) => data.readInt32LE(o) / 2147483648
    : format === 3 && bits === 32 ? (o) => data.readFloatLE(o)
    : null;
  if (!read) throw new Error(`unsupported WAV (format ${format}, ${bits}-bit): save as 16-bit PCM`);
  if (rate < TARGET_RATE) throw new Error(`sample rate ${rate} Hz is below ${TARGET_RATE} Hz`);
  const frames = Math.floor(data.length / (bytes * channels));
  const mono = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let ch = 0; ch < channels; ch++) sum += read((i * channels + ch) * bytes);
    mono[i] = sum / channels;
  }
  return Buffer.from(encodeWav(downsample(mono, rate), TARGET_RATE));
}
