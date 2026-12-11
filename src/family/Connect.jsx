// Pair the elder's phone: a QR code they scan with the phone camera (it opens
// /app?pair=CODE), or the 6-character code typed into Second Voice.
import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { familyApi } from '../lib/familyApi.js';
import { Icon } from './ui.jsx';

export default function Connect({ elderName, initialDevices, onPaired }) {
  const [pair, setPair] = useState(null);
  const [qr, setQr] = useState('');
  const [left, setLeft] = useState(0);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const base = useRef(initialDevices);
  const onPairedRef = useRef(onPaired);
  onPairedRef.current = onPaired;

  async function newCode() {
    setError('');
    try {
      const p = await familyApi.pairCode();
      const url = `${window.location.origin}/app?pair=${p.code}`;
      setPair({ ...p, url });
      setQr(await QRCode.toDataURL(url, { width: 520, margin: 1, color: { dark: '#14213d', light: '#ffffff' } }));
    } catch {
      setError('Could not create a code. Check the connection.');
    }
  }

  useEffect(() => {
    newCode();
  }, []);

  // Countdown, and watch for the phone to appear.
  useEffect(() => {
    if (!pair || done) return undefined;
    const update = () => setLeft(Math.max(0, Math.round((pair.expiresAt - Date.now()) / 1000)));
    update(); // straight away: a new code must not show "expired" for its first second
    const tick = setInterval(update, 1000);
    const watch = setInterval(async () => {
      try {
        const s = await familyApi.state();
        if (s.devices.length > base.current) {
          setDone(true);
          setTimeout(() => onPairedRef.current(), 1600);
        }
      } catch {
        /* keep waiting */
      }
    }, 2500);
    return () => {
      clearInterval(tick);
      clearInterval(watch);
    };
  }, [pair, done]);

  if (done) {
    return (
      <div className="card-f" style={{ textAlign: 'center' }}>
        <div className="empty-icon">
          <Icon name="check" size={32} />
        </div>
        <h2>{elderName}’s phone is connected</h2>
        <p className="muted">It now speaks {elderName}’s language and knows to tell you.</p>
      </div>
    );
  }

  const mm = String(Math.floor(left / 60)).padStart(1, '0');
  const ss = String(left % 60).padStart(2, '0');
  return (
    <div className="card-f qr-box">
      <p style={{ marginTop: 0 }}>
        On <b>{elderName}’s phone</b>, open the <b>camera</b> and point it at this code.
      </p>
      {qr ? <img src={qr} alt={`QR code to connect ${elderName}'s phone`} /> : <div className="spin" style={{ margin: '40px auto' }} />}
      {pair && (
        <>
          <p className="pair-code" aria-label={`Code ${pair.code.split('').join(' ')}`}>
            {pair.code}
          </p>
          <p className="muted small" style={{ margin: 0 }}>
            Or open <b>{window.location.host}/app</b> on their phone and enter this code.
          </p>
          {/* Not in the same room: send the same link on WhatsApp. It works once, for 15 minutes. */}
          {left > 0 && (
            <a
              className="btn ghost block"
              style={{ marginTop: 12 }}
              href={`https://wa.me/?text=${encodeURIComponent(
                `Tap this on your phone to turn on Second Voice (works once, for 15 minutes): ${pair.url}`,
              )}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Icon name="send" /> Send the link on WhatsApp
            </a>
          )}
          <p className="waiting" style={{ marginTop: 14 }}>
            <span className="spin" /> Waiting for {elderName}’s phone… {left > 0 ? `${mm}:${ss}` : 'expired'}
          </p>
          {left === 0 && (
            <button type="button" className="btn ghost block" style={{ marginTop: 10 }} onClick={newCode}>
              New code
            </button>
          )}
        </>
      )}
      {error && <p className="error-msg">{error}</p>}
    </div>
  );
}
