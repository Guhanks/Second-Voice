// /call?c=CODE: the CALLER's side of a protected call (the demo of Second Voice
// carrying the call from the first ring). In the demo, the person playing the
// scammer opens the link the family made and taps Call; the elder's phone rings in
// the Second Voice app. In the real product this side is any ordinary phone: the
// call reaches Second Voice because the elder's number forwards unknown callers.
import { useEffect, useRef, useState } from 'react';
import { dial, webCallSupported } from '../lib/webcall.js';
import { speak } from '../lib/tts.js';
import './call.css';

const LABEL = {
  idle: 'Ready to call',
  calling: 'Connecting…',
  ringing: 'Ringing…',
  connected: 'Connected',
  secondvoice: 'Second Voice is speaking on the line',
  ended: 'Call ended',
  declined: 'Call declined',
  missed: 'No answer',
  offline: 'The phone is not reachable. Open Second Voice on the elder’s phone and try again.',
  expired: 'This call link has expired. Ask the family for a new one.',
  failed: 'Could not connect. Put both phones on the same Wi-Fi and try again.',
};
const LIVE = new Set(['calling', 'ringing', 'connected', 'secondvoice']);
const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export default function Caller() {
  const code = new URLSearchParams(window.location.search).get('c') || '';
  const [from, setFrom] = useState('+91 70XXX 12345');
  const [status, setStatus] = useState('idle');
  const [said, setSaid] = useState('');
  const [secs, setSecs] = useState(0);
  const callRef = useRef(null);

  useEffect(() => {
    if (status !== 'connected' && status !== 'secondvoice') return undefined;
    const id = setInterval(() => setSecs((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [status]);
  useEffect(() => () => callRef.current?.hangUp(), []);

  async function start() {
    setSaid('');
    setSecs(0);
    try {
      let connected = null; // "Connected", spoken once; Second Voice's lines wait for it
      callRef.current = await dial({
        code,
        from,
        onStatus: (st) => {
          setStatus(st);
          if (st === 'connected' && !connected) connected = speak('Connected.', 'en', { rate: 0.95 }).catch(() => {});
        },
        onSay: async ({ text, lang }) => {
          await connected;
          setSaid(text);
          await speak(text, lang, { rate: 0.95 }); // what the scammer hears on the line
        },
      });
    } catch {
      setStatus('failed');
    }
  }

  if (!code) return <main className="caller"><p className="caller-note">This link is missing its code. Open the link from the family app.</p></main>;
  if (!webCallSupported()) return <main className="caller"><p className="caller-note">This browser can’t make calls. Open the link in Chrome.</p></main>;

  const live = LIVE.has(status);
  return (
    <main className="caller">
      <p className="caller-kicker">Demo · the caller’s phone</p>
      <h1>Call the elder</h1>
      {!live && (
        <label className="caller-field">
          <span>Show my number as</span>
          <input value={from} onChange={(e) => setFrom(e.target.value)} maxLength={40} />
        </label>
      )}
      <p className={`caller-status s-${status}`} role="status">
        {LABEL[status]}
        {(status === 'connected' || status === 'secondvoice') && ` · ${mmss(secs)}`}
      </p>
      {said && (
        <p className="caller-said">
          <b>On the line:</b> “{said}”
        </p>
      )}
      {live ? (
        <button type="button" className="caller-btn hang" onClick={() => callRef.current?.hangUp()}>
          📵 Hang up
        </button>
      ) : (
        <button type="button" className="caller-btn call" onClick={start}>
          📞 Call
        </button>
      )}
      <p className="caller-note">
        In the real product this is any ordinary phone. Unknown callers reach the elder through the Second Voice line, so the
        call is checked from the first second, with no app, merge or tap on this side. Nothing is recorded.
      </p>
    </main>
  );
}
