// Family Settings: try a protected call (the demo of Second Voice carrying the call
// from the first ring). Makes a caller link for this household; whoever opens it (in
// the demo, the person playing the scammer) can call the elder's paired phone through
// Second Voice, and Call Guard checks the call from the first second.
import { useState } from 'react';
import QRCode from 'qrcode';
import { familyApi } from '../lib/familyApi.js';
import { Icon } from './ui.jsx';

export default function ProtectedCall({ elderName }) {
  const [link, setLink] = useState(null); // { url, qr }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [screen, setScreen] = useState(true);

  async function make() {
    setBusy(true);
    setError('');
    try {
      const { code } = await familyApi.callLink(screen);
      const url = `${window.location.origin}/call?c=${code}`;
      const qr = await QRCode.toDataURL(url, { width: 360, margin: 1, color: { dark: '#1f1612', light: '#ffffff' } });
      setLink({ url, qr });
    } catch {
      setError('Could not make the link. Check the connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card-f small">
      <h3 style={{ marginTop: 0 }}>Try a protected call</h3>
      <p style={{ marginTop: 0 }}>
        The real product: unknown callers reach {elderName} through the Second Voice line, so every call is checked from the
        first second, with no tap, no merge and no speakerphone. Try it now: open this link on another phone and call{' '}
        {elderName}’s phone. Play the scammer and see what happens. Nothing is recorded.
      </p>
      {!link && (
        <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', marginBottom: 12 }}>
          <input type="checkbox" checked={screen} onChange={(e) => setScreen(e.target.checked)} style={{ marginTop: 4 }} />
          <span>
            <b>Screen calls first.</b> Second Voice answers, tells the caller the call is screened, and asks who they are. A
            scammer hears “busy, you’ll get a call back” and {elderName}’s phone never rings. Safe callers are put through.
          </span>
        </label>
      )}
      {!link && (
        <button type="button" className="btn primary block" onClick={make} disabled={busy}>
          <Icon name="phone" /> {busy ? 'Making the link…' : 'Make a caller link'}
        </button>
      )}
      {link && (
        <div className="stack" style={{ alignItems: 'center', textAlign: 'center' }}>
          <img src={link.qr} alt={`QR code: call ${elderName} through Second Voice`} width="200" height="200" />
          <p className="muted small" style={{ margin: 0, overflowWrap: 'anywhere' }}>
            {link.url}
          </p>
          <button
            type="button"
            className="btn ghost"
            onClick={() => {
              navigator.clipboard?.writeText(link.url).catch(() => {});
              setCopied(true);
            }}
          >
            <Icon name="copy" /> {copied ? 'Copied' : 'Copy link'}
          </button>
          <p className="muted small" style={{ margin: 0 }}>
            Works for 24 hours. Keep Second Voice open on {elderName}’s phone, with both phones on the internet (the same
            Wi-Fi is most reliable).
          </p>
        </div>
      )}
      {error && <p className="error-msg">{error}</p>}
    </div>
  );
}
