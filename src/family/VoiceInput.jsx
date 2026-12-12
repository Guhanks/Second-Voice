// Speak instead of typing. Tap the mic, talk, tap again (or stop after 20 s): Gemini
// writes down what was said (/api/transcribe, any Indian language or English) and the
// text goes into the message box to check before sending. Nothing is stored.
import { useEffect, useRef, useState } from 'react';
import { Icon } from './ui.jsx';

const MAX_MS = 20000;

const toBase64 = (blob) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = reject;
    r.readAsDataURL(blob);
  });

export default function VoiceInput({ lang, onText, disabled }) {
  const [state, setState] = useState('idle'); // idle | recording | working
  const [error, setError] = useState('');
  const rec = useRef(null);
  const alive = useRef(true);

  useEffect(
    () => () => {
      alive.current = false;
      const r = rec.current;
      if (r?.mr.state === 'recording') r.mr.stop(); // closing the sheet turns the mic off
    },
    [],
  );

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
        const res = await fetch('/api/transcribe', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ audio: await toBase64(blob), mime, lang }),
          signal: AbortSignal.timeout(30000),
        });
        const out = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(out.error || 'failed');
        const text = String(out.transcript || '').trim();
        if (!alive.current) return;
        if (text) onText(text);
        else setError('No words came through. Try again closer to the phone.');
      } catch (e) {
        if (alive.current)
          setError(e.message === 'not_configured' ? 'Speaking isn’t set up on the server yet. Type instead.' : 'Couldn’t write that down. Try again, or type it.');
      } finally {
        if (alive.current) setState('idle');
      }
    };
    mr.start();
    rec.current = { mr, timer: setTimeout(() => mr.state === 'recording' && mr.stop(), MAX_MS) };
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
        aria-label={state === 'recording' ? 'Stop and write it down' : 'Speak your message'}
        aria-pressed={state === 'recording'}
      >
        {state === 'working' ? <span className="spin" /> : <Icon name={state === 'recording' ? 'x' : 'mic'} />}
      </button>
      {(state !== 'idle' || error) && (
        <p className={`small mic-status ${error ? 'err' : ''}`} role="status">
          {error || (state === 'recording' ? 'Listening… tap ✕ when you’ve finished.' : 'Writing it down…')}
        </p>
      )}
    </>
  );
}
