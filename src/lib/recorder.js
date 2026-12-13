// Records the user's voice in the browser and hands back a 16 kHz mono WAV.
// Unlike the browser's own speech recogniser, we hold the audio ourselves, so:
//  - noise suppression, echo cancellation and gain control are really applied
//  - the audio goes to Gemini, which detects the language from the speech itself
// The audio lives only in memory and is discarded after the request.
import { concat, createVad, downsample, encodeWav, rms, TARGET_RATE } from './audio.js';

let stream = null;

export const recorderSupported = () =>
  typeof navigator !== 'undefined' &&
  !!navigator.mediaDevices?.getUserMedia &&
  !!(window.AudioContext || window.webkitAudioContext);

let users = 0; // recordings and streams using the mic right now

async function openMic() {
  if (stream && stream.getTracks().some((t) => t.readyState === 'live')) return stream;
  stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
  });
  return stream;
}

/** Turn the microphone off (and the browser's recording indicator). */
export function releaseMic() {
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
}

// Collects 2048-sample frames off the audio thread.
const WORKLET = `class SvCapture extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(2048); this.n = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) for (let i = 0; i < ch.length; i++) {
      this.buf[this.n++] = ch[i];
      if (this.n === this.buf.length) { this.port.postMessage(this.buf.slice(0)); this.n = 0; }
    }
    return true;
  }
}
registerProcessor('sv-capture', SvCapture);`;

/**
 * Record one utterance.
 * Resolves (never rejects) with { status, wav?, ms } where status is
 * 'ok' | 'nospeech' | 'denied' | 'unsupported' | 'error' | 'aborted'.
 */
// done: an AbortSignal for "I'm done" (tapped): stop now and keep what was said, instead of
// waiting for silence that a loud room may never give.
export async function record({ signal, done, silenceMs = 3000, maxWaitMs = 20000, maxTotalMs = 60000, onLevel, onSpeech } = {}) {
  if (!recorderSupported()) return { status: 'unsupported' };
  if (signal?.aborted) return { status: 'aborted' };

  let mic;
  try {
    mic = await openMic();
  } catch (err) {
    const denied = err?.name === 'NotAllowedError' || err?.name === 'NotFoundError' || err?.name === 'SecurityError';
    return { status: denied ? 'denied' : 'error' };
  }
  // Answered (or cancelled) while the mic was opening: don't record, and don't leave it on.
  if (signal?.aborted) {
    if (!users) releaseMic();
    return { status: 'aborted' };
  }
  users += 1;

  const Ctx = window.AudioContext || window.webkitAudioContext;
  let ctx;
  try {
    // Ask for 16 kHz directly; the browser resamples (we still downsample if it refuses).
    ctx = new Ctx({ sampleRate: TARGET_RATE });
  } catch {
    ctx = new Ctx();
  }

  return new Promise((resolve) => {
    const chunks = [];
    const vad = createVad({ silenceMs, maxWaitMs, maxTotalMs });
    const t0 = performance.now();
    let settled = false;
    let node = null;
    let source = null;
    let sink = null;

    // Backstops that don't depend on audio frames arriving (a stalled audio graph
    // must never leave the elder waiting forever).
    const waitTimer = setTimeout(() => !vad.heard && finish('nospeech'), maxWaitMs + 1000);
    const capTimer = setTimeout(() => finish(vad.heard ? 'ok' : 'nospeech'), maxTotalMs + 1000);

    const finish = (status) => {
      if (settled) return;
      settled = true;
      users = Math.max(0, users - 1);
      clearTimeout(waitTimer);
      clearTimeout(capTimer);
      signal?.removeEventListener('abort', onAbort);
      try {
        source?.disconnect();
        node?.disconnect();
        sink?.disconnect();
        if (node?.port) node.port.onmessage = null;
      } catch {
        /* ignore */
      }
      const rate = ctx.sampleRate;
      ctx.close().catch(() => {});
      onLevel?.(0);
      const ms = Math.round(performance.now() - t0);
      if (status !== 'ok') return resolve({ status, ms });
      const pcm = downsample(concat(chunks), rate, TARGET_RATE);
      resolve({ status, ms, wav: new Blob([encodeWav(pcm, TARGET_RATE)], { type: 'audio/wav' }) });
    };
    const onAbort = () => finish('aborted');
    signal?.addEventListener('abort', onAbort, { once: true });
    done?.addEventListener('abort', () => finish(vad.heard ? 'ok' : 'nospeech'), { once: true });

    const onFrame = (frame) => {
      if (settled) return;
      chunks.push(frame);
      const level = rms(frame);
      onLevel?.(Math.min(1, level * 10));
      const ev = vad.push(level, performance.now() - t0);
      if (ev === 'speech') onSpeech?.();
      else if (ev === 'end:ok') finish('ok');
      else if (ev === 'end:nospeech') finish('nospeech');
    };

    (async () => {
      try {
        await ctx.resume();
        source = ctx.createMediaStreamSource(mic);
        sink = ctx.createGain();
        sink.gain.value = 0; // keep the graph running without playing the mic back
        sink.connect(ctx.destination);
        if (ctx.audioWorklet) {
          const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
          await ctx.audioWorklet.addModule(url);
          URL.revokeObjectURL(url);
          node = new AudioWorkletNode(ctx, 'sv-capture');
          node.port.onmessage = (e) => onFrame(e.data);
        } else {
          node = ctx.createScriptProcessor(2048, 1, 1);
          node.onaudioprocess = (e) => onFrame(e.inputBuffer.getChannelData(0).slice(0));
        }
        source.connect(node);
        node.connect(sink);
      } catch {
        finish('error');
      }
    })();
  });
}

/**
 * Call Guard: keep the microphone open and let the caller take the most recent
 * few seconds as a WAV whenever it wants to check. Only the last `keepMs` of audio
 * is held, in memory; nothing is written anywhere.
 * Resolves with { status: 'ok', window(ms), heardMs(), silentMs(), elapsedMs(), stop() }
 * or { status: 'denied' | 'unsupported' | 'error' | 'aborted' }.
 *  - heardMs(): ms of sound above the speech level since the last window() call
 *  - silentMs(): how long the input has been pure digital zeros (a phone that blocks
 *    the mic during a call delivers exactly this, not quiet noise)
 */
export async function startStream({ signal, onLevel, keepMs = 30000, speechLevel = 0.012, source: given = null } = {}) {
  if (!recorderSupported()) return { status: 'unsupported' };
  if (signal?.aborted) return { status: 'aborted' };
  // `source`: listen to this stream instead of the microphone (a protected call: both
  // voices, mixed). It belongs to the call, so it isn't counted or released here.
  let mic = given;
  if (!mic) {
    try {
      mic = await openMic();
    } catch (err) {
      const denied = err?.name === 'NotAllowedError' || err?.name === 'NotFoundError' || err?.name === 'SecurityError';
      return { status: denied ? 'denied' : 'error' };
    }
  }
  if (signal?.aborted) {
    if (!users && !given) releaseMic();
    return { status: 'aborted' };
  }
  if (!given) users += 1;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  let ctx;
  try {
    ctx = new Ctx({ sampleRate: TARGET_RATE });
  } catch {
    ctx = new Ctx();
  }

  const chunks = [];
  let held = 0;
  let heard = 0;
  let zeroSince = null;
  let stopped = false;
  let node = null;
  let source = null;
  let sink = null;
  const t0 = performance.now();
  const frameMs = (n) => (n / ctx.sampleRate) * 1000;

  const onFrame = (frame) => {
    if (stopped) return;
    chunks.push(frame);
    held += frame.length;
    const maxHeld = (keepMs / 1000) * ctx.sampleRate;
    while (held - chunks[0].length >= maxHeld) held -= chunks.shift().length;
    const level = rms(frame);
    onLevel?.(Math.min(1, level * 10));
    if (level >= speechLevel) heard += frameMs(frame.length);
    if (level === 0) zeroSince ??= performance.now();
    else zeroSince = null;
  };

  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (!given) users = Math.max(0, users - 1);
    signal?.removeEventListener('abort', stop);
    try {
      source?.disconnect();
      node?.disconnect();
      sink?.disconnect();
      if (node?.port) node.port.onmessage = null;
    } catch {
      /* ignore */
    }
    ctx.close().catch(() => {});
    chunks.length = 0;
    onLevel?.(0);
  };
  signal?.addEventListener('abort', stop, { once: true });

  try {
    await ctx.resume();
    source = ctx.createMediaStreamSource(mic);
    sink = ctx.createGain();
    sink.gain.value = 0;
    sink.connect(ctx.destination);
    if (ctx.audioWorklet) {
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
      await ctx.audioWorklet.addModule(url);
      URL.revokeObjectURL(url);
      node = new AudioWorkletNode(ctx, 'sv-capture');
      node.port.onmessage = (e) => onFrame(e.data);
    } else {
      node = ctx.createScriptProcessor(2048, 1, 1);
      node.onaudioprocess = (e) => onFrame(e.inputBuffer.getChannelData(0).slice(0));
    }
    source.connect(node);
    node.connect(sink);
  } catch {
    stop();
    return { status: signal?.aborted ? 'aborted' : 'error' };
  }

  return {
    status: 'ok',
    window(ms) {
      if (stopped || !chunks.length) return null;
      const want = Math.round((ms / 1000) * ctx.sampleRate);
      const recent = [];
      let n = 0;
      for (let i = chunks.length - 1; i >= 0 && n < want; i--) {
        recent.unshift(chunks[i]);
        n += chunks[i].length;
      }
      heard = 0;
      const pcm = downsample(concat(recent), ctx.sampleRate, TARGET_RATE);
      return new Blob([encodeWav(pcm, TARGET_RATE)], { type: 'audio/wav' });
    },
    heardMs: () => heard,
    silentMs: () => (zeroSince == null ? 0 : performance.now() - zeroSince),
    elapsedMs: () => performance.now() - t0,
    stop,
  };
}
