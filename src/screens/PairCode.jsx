// Connect this phone to the family without a QR scan: the family member types
// the 6-character code from the Family app. (Scanning the QR does this for them.)
import { useState } from 'react';
import { pairWithCode } from '../lib/deviceApi.js';
import { CloseIcon, ShieldIcon } from './icons.jsx';

export default function PairCode({ onPaired, onHome, initialCode = '', status: initialStatus = '' }) {
  const [code, setCode] = useState(initialCode);
  const [status, setStatus] = useState(initialStatus);

  async function submit(e) {
    e?.preventDefault();
    setStatus('working');
    try {
      onPaired(await pairWithCode(code.trim()));
    } catch (err) {
      setStatus(err.code === 'code_invalid_or_expired' ? 'expired' : 'error');
    }
  }

  return (
    <main className="screen pair">
      <button type="button" className="corner-btn" onClick={onHome} aria-label="Back">
        <CloseIcon />
      </button>
      <ShieldIcon className="pair-shield" />
      <h1 className="pair-title">Connect to family</h1>
      <p className="pair-help">
        In the <b>Second Voice Family</b> app, tap <b>Connect phone</b> and type the code shown there.
      </p>
      <form onSubmit={submit} className="pair-form">
        <input
          className="pair-input"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
          placeholder="K7M2QX"
          aria-label="Six-character code"
          autoCapitalize="characters"
          autoComplete="one-time-code"
          inputMode="text"
        />
        <button type="submit" className="done-btn ready" disabled={code.length !== 6 || status === 'working'}>
          {status === 'working' ? 'Connecting…' : 'Connect'}
        </button>
      </form>
      {status === 'expired' && <p className="pair-error">That code has expired or was already used. Make a new one in the Family app.</p>}
      {status === 'error' && <p className="pair-error">Couldn’t connect. Check the internet and try again.</p>}
    </main>
  );
}
