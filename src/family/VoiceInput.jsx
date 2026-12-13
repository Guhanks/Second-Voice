// Speak instead of typing. Tap the mic, talk, tap again (or stop after 20 s): Gemini
// writes down what was said (/api/transcribe, any Indian language or English) and the
// text goes into the message box to check before sending. Nothing is stored.
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Icon } from './ui.jsx';
import { createVad, rms } from '../lib/audio.js';
import { heardStopPhrase, listenForWakeWord, wakeSupported } from '../lib/wakeWord.js';

const MAX_MS = 20000;

// endpoint / onResult: send the recording somewhere else and get the whole answer
// (the voice sign-up uses /api/family/setup-fill). Default: /api/transcribe -> onText.
// stopPhrase: keep recording through pauses until "Saathi over" (any of the 13
// languages) is said; if the phone can't listen for it while recording, fall back
// to stopping after 5 s of silence.
// autoStop: stop by itself after ~2 s of silence once the person has spoken (no tap
// needed: the "Hey Saathi" sign-up). ref.start() starts recording from outside.
// onStateChange(idle | recording | working) lets the parent pause its wake word.

const toBase64 = (blob) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = reject;
    r.readAsDataURL(blob);
  });

const VoiceInput = forwardRef(function VoiceInput(
  { lang, onText, onResult, onStateChange, disabled, endpoint = '/api/transcribe', maxMs = MAX_MS, autoStop = false, stopPhrase = false, label = 'Speak your message', busyText = 'Writing it down…' },
  ref,
) {
  const [state, setStateRaw] = useState('idle'); // idle | recording | working
  const setState = (s) => {
    setStateRaw(s);
    onStateChange?.(s);
  };
  const [error, setError] = useState('');
  const [phrase, setPhrase] = useState(false); // listening for "Saathi over" right now
  const rec = useRef(null);
  const alive = useRef(true);

  useEffect(
    () => () => {
      alive.current = false;
      const r = rec.current;
      r?.stopPhrase?.();
      if (r?.mr.state === 'recording') r.mr.stop(); // closing the sheet turns the mic off
    },
    [],
  );

  useImperativeHandle(ref, () => ({ start: () => !rec.current && state === 'idle' && start() }));

  async function start() {
    setError('');
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setError('This browser can’t record. Type the message instead.');
      return;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      setError('Allow the microphone to speak your message.');
      return;
    }
    const type = ['audio/webm', 'audio/mp4', 'audio/ogg'].find((t) => MediaRecorder.isTypeSupported?.(t)) || '';
    const mr = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    const chunks = [];
    mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    mr.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      clearTimeout(rec.current?.timer);
      clearInterval(rec.current?.poll);
      rec.current?.ctx?.close().catch(() => {});
      rec.current?.stopPhrase?.();
      setPhrase(false);
      rec.current = null;
      if (!alive.current) return;
      const mime = (mr.mimeType || type || 'audio/webm').split(';')[0];
      const blob = new Blob(chunks, { type: mime });
      if (blob.size < 2000) {
        setState('idle');
        setError('That was too short. Tap the mic, speak, then tap again.');
        return;
      }
      setState('working');
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ audio: await toBase64(blob), mime, lang }),
          signal: AbortSignal.timeout(30000),
        });
        const out = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(out.error || 'failed');
        const text = String(out.transcript || '').trim();
        if (!alive.current) return;
        if (onResult) onResult(out);
        else if (text) onText(text);
        else setError('No words came through. Try again closer to the phone.');
      } catch (e) {
        if (alive.current)
          setError(e.message === 'not_configured' ? 'Speaking isn’t set up on the server yet. Type instead.' : 'Couldn’t write that down. Try again, or type it.');
      } finally {
        if (alive.current) setState('idle');
      }
    };
    mr.start();
    rec.current = { mr, timer: setTimeout(() => mr.state === 'recording' && mr.stop(), maxMs) };
    // Stop on its own after `silenceMs` of quiet once they've spoken, or 8 s with nothing said.
    const stopOnSilence = (silenceMs) => {
      if (!rec.current || rec.current.poll) return;
      try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const an = ctx.createAnalyser();
        an.fftSize = 2048;
        ctx.createMediaStreamSource(stream).connect(an);
        const buf = new Float32Array(an.fftSize);
        const vad = createVad({ silenceMs, maxWaitMs: 8000, maxTotalMs: maxMs });
        const t0 = performance.now();
        rec.current.ctx = ctx;
        rec.current.poll = setInterval(() => {
          an.getFloatTimeDomainData(buf);
          const ev = vad.push(rms(buf), performance.now() - t0);
          if (ev?.startsWith('end') && mr.state === 'recording') mr.stop();
        }, 100);
      } catch {
        /* no Web Audio: stops at maxMs or on a tap */
      }
    };
    if (stopPhrase && wakeSupported()) {
      // Pauses are fine: only "Saathi over" (or a tap, or maxMs) ends it.
      let ended = false;
      rec.current.stopPhrase = listenForWakeWord({
        match: heardStopPhrase,
        onWake: () => {
          ended = true;
          if (mr.state === 'recording') mr.stop();
        },
        onState: (st) => {
          if (st === 'listening') setPhrase(true);
          else if (!ended && mr.state === 'recording') {
            setPhrase(false);
            stopOnSilence(5000); // this phone can't listen while recording: a longer pause ends it
          }
        },
      });
    } else if (stopPhrase) stopOnSilence(5000);
    else if (autoStop) stopOnSilence(2000);
    setState('recording');
  }

  const stop = () => rec.current?.mr.state === 'recording' && rec.current.mr.stop();

  return (
    <>
      <button
        type="button"
        className={`icon-btn mic-btn ${state}`}
        disabled={disabled || state === 'working'}
        onClick={state === 'recording' ? stop : start}
        aria-label={state === 'recording' ? 'Stop and write it down' : label}
        aria-pressed={state === 'recording'}
      >
        {state === 'working' ? <span className="spin" /> : <Icon name={state === 'recording' ? 'x' : 'mic'} />}
      </button>
      {(state !== 'idle' || error) && (
        <p className={`small mic-status ${error ? 'err' : ''}`} role="status">
          {error ||
            (state === 'recording'
              ? phrase
                ? 'Listening… pause as much as you like. Say “Saathi over” when you’re done.'
                : stopPhrase || autoStop
                ? 'Listening… I’ll stop when you finish talking.'
                : 'Listening… tap ✕ when you’ve finished.'
              : busyText)}
        </p>
      )}
    </>
  );
});

export default VoiceInput;
