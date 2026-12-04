// A second family member opens an invite link: /family/join?code=XXXXXXXX
import { useState } from 'react';
import { familyApi } from '../lib/familyApi.js';
import { Icon } from './ui.jsx';

export default function Join({ code: initialCode, onJoined }) {
  const [code, setCode] = useState(initialCode);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function join(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const out = await familyApi.join({ code, name, phone });
      onJoined(out.token);
    } catch (err) {
      setError(err.code === 'code_invalid_or_expired' ? 'This invite has expired. Ask for a new link.' : 'Could not join. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="f-page narrow-bottom">
      <div className="f-top">
        <span className="f-brand">
          <Icon name="shield" /> Second Voice <span className="muted">Family</span>
        </span>
      </div>
      <div className="hero-f">
        <div className="glow" />
        <h1>You’ve been invited to help protect a parent.</h1>
        <p>You’ll get an alert if they get a scam call or aren’t feeling well.</p>
      </div>
      <form className="card-f" onSubmit={join}>
        <label className="field">
          <span>Invite code</span>
          <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} required />
        </label>
        <label className="field">
          <span>Your name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ravi" required />
        </label>
        <label className="field">
          <span>Your mobile number (optional)</span>
          <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" />
        </label>
        {error && <p className="error-msg">{error}</p>}
        <button type="submit" className="btn primary block" disabled={busy}>
          {busy ? 'Joining…' : 'Join the family'}
        </button>
      </form>
    </div>
  );
}
