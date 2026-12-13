// Family Settings: the real phone line (Twilio). A caller dials the Second Voice
// number, the elder's real phone rings, and the server checks 6-second snippets of
// the caller's voice. Switched on here, once, with the elder's agreement.
import { useEffect, useState } from 'react';
import { familyApi } from '../lib/familyApi.js';
import { Icon } from './ui.jsx';

const ERRORS = {
  bad_phone: 'That number doesn’t look right. Use a 10-digit Indian mobile number.',
  agreement_required: 'Please confirm that they agreed.',
};

export default function PhoneLine({ elderName }) {
  const [state, setState] = useState(null);
  const [phone, setPhone] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    familyApi
      .phoneLine()
      .then((s) => {
        setState(s);
        if (s.elderPhone) setPhone(s.elderPhone);
      })
      .catch(() => setState({ ready: false }));
  }, []);

  if (!state?.ready) return null; // the server has no Twilio account: nothing to show

  async function save(on) {
    setBusy(true);
    setError('');
    try {
      setState(on ? await familyApi.setPhoneLine({ elderPhone: phone, agreed }) : await familyApi.clearPhoneLine());
    } catch (e) {
      setError(ERRORS[e?.code] || 'Could not save. Check the connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card-f small">
      <h3 style={{ marginTop: 0 }}>Real phone line</h3>
      <p style={{ marginTop: 0 }}>
        Callers ring the Second Voice number and {elderName}’s own phone rings as normal. Second Voice hears only the
        caller’s voice, checks a few 6-second snippets (never the whole call) and keeps nothing. On a scam, the caller
        hears a polite goodbye, the call ends, {elderName} gets a call back explaining why, and you get the alert.
      </p>
      {state.on ? (
        <>
          <p className="muted small" style={{ margin: '0 0 12px' }}>
            <Icon name="check" /> On. Calls to the line ring {state.elderPhone}.
          </p>
          <button type="button" className="btn ghost" onClick={() => save(false)} disabled={busy}>
            Switch the line off
          </button>
        </>
      ) : (
        <div className="stack">
          {state.usedByOther && (
            <p className="muted small" style={{ margin: 0 }}>
              The line is currently set up for another family. Switching it on here moves it to {elderName}.
            </p>
          )}
          <label className="field">
            <span>{elderName}’s mobile number</span>
            <input type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98765 43210" />
          </label>
          <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} style={{ marginTop: 4 }} />
            <span>
              {elderName} agreed: Second Voice may check short snippets of the caller’s voice on calls to this line.
            </span>
          </label>
          <button type="button" className="btn primary block" onClick={() => save(true)} disabled={busy || !phone || !agreed}>
            <Icon name="phone" /> {busy ? 'Saving…' : 'Switch the line on'}
          </button>
        </div>
      )}
      {error && <p className="error-msg">{error}</p>}
    </div>
  );
}
