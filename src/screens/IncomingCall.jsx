// A protected call ringing on the elder's phone (the demo of Second Voice carrying
// the call from the first ring). Looks like a normal incoming call: big green Answer,
// big red Decline. Rings and vibrates until answered, declined or missed.
import { useEffect } from 'react';

const CHECKED = {
  safe: { cls: 'safe', text: '✅ Checked by Second Voice: looks safe' },
  careful: { cls: 'careful', text: '⚠️ Checked by Second Voice: be careful, never share an OTP or money' },
  unclear: { cls: 'careful', text: '🛡️ Second Voice could not tell. Be careful.' },
};

/** Second Voice is answering a call first: this phone stays quiet (no ring). */
export function Screening({ from }) {
  return (
    <div className="screening-card" role="status" aria-live="polite">
      <span className="spinner small" aria-hidden="true" />
      <span>
        <strong>🛡️ Second Voice is checking a call</strong>
        From {from}. Your phone will ring only if it is safe.
      </span>
    </div>
  );
}

export default function IncomingCall({ from, checked, onAnswer, onDecline }) {
  useEffect(() => {
    let ctx = null;
    let stop = false;
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
    } catch {
      /* no sound: the screen and vibration still show it */
    }
    // A classic two-tone ring: 0.4 s on, 0.2 s off, 0.4 s on, then 2 s quiet.
    const ringOnce = () => {
      if (stop || !ctx) return;
      const now = ctx.currentTime;
      [0, 0.6].forEach((at) => {
        [440, 480].forEach((f) => {
          const o = ctx.createOscillator();
          const g = ctx.createGain();
          o.frequency.value = f;
          g.gain.setValueAtTime(0.0001, now + at);
          g.gain.exponentialRampToValueAtTime(0.12, now + at + 0.02);
          g.gain.setValueAtTime(0.12, now + at + 0.38);
          g.gain.exponentialRampToValueAtTime(0.0001, now + at + 0.4);
          o.connect(g).connect(ctx.destination);
          o.start(now + at);
          o.stop(now + at + 0.42);
        });
      });
    };
    ctx?.resume().catch(() => {});
    ringOnce();
    const ring = setInterval(ringOnce, 3000);
    navigator.vibrate?.([800, 400, 800, 1800]);
    const buzz = setInterval(() => navigator.vibrate?.([800, 400, 800]), 3000);
    return () => {
      stop = true;
      clearInterval(ring);
      clearInterval(buzz);
      navigator.vibrate?.(0);
      ctx?.close().catch(() => {});
    };
  }, []);

  return (
    <div className="incoming" role="dialog" aria-label={`Incoming call from ${from}`}>
      <p className="incoming-kicker">Incoming call</p>
      <div className="incoming-avatar" aria-hidden="true">
        {String(from || '?').trim().charAt(0).toUpperCase()}
      </div>
      <h1 className="incoming-from">{from}</h1>
      {checked ? (
        <p className={`incoming-guard checked ${CHECKED[checked.kind]?.cls || ''}`}>
          {(CHECKED[checked.kind] || CHECKED.unclear).text}
          {checked.claims && <small>Caller says: {checked.claims}</small>}
        </p>
      ) : (
        <p className="incoming-guard">🛡️ Protected by Second Voice</p>
      )}
      <div className="incoming-actions">
        <button type="button" className="incoming-btn decline" onClick={onDecline} aria-label="Decline">
          <span aria-hidden="true">📵</span>
          Decline
        </button>
        <button type="button" className="incoming-btn answer" onClick={onAnswer} aria-label="Answer">
          <span aria-hidden="true">📞</span>
          Answer
        </button>
      </div>
    </div>
  );
}
