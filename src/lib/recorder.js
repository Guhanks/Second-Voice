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
export async function record({ signal, silenceMs = 3000, maxWaitMs = 20000, maxTotalMs = 60000, onLevel, onSpeech } = {}) {
  if (!recorderSupported()) return { status: 'unsupported' };
  if (signal?.aborted) return { status: 'aborted' };

  let mic;
  try {
    mic = await openMic();
  } catch (err) {
    const denied = err?.name === 'NotAllowedError' || err?.name === 'NotFoundError' || err?.name === 'SecurityError';
    return { status: denied ? 'denied' : 'error' };
  }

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
