// Scam Number Network, in the Family app.
//  - ReportNumber: on an alert, flag the number that called. From then on every
//    family and partner who checks it sees "reported by N families".
//  - CheckNumber: before calling back (or picking up), check a number.
// Only a masked form (+91 98XXX XX210) ever comes back from the server.
import { useState } from 'react';
import { familyApi } from '../lib/familyApi.js';
import { SCAM_TYPE_LABEL } from '../lib/history.js';
import { Icon, timeAgo } from './ui.jsx';
import { NUMBER_CONFIRMED_AT } from '../../ai/guardrails.js';

const ERR = {
  bad_number: 'That doesn’t look like a phone number.',
  toll_free:
    'That’s a toll-free (1800 / 1860) number, an official company line, so it can’t be flagged here. If a caller used it to ask for an OTP or money, report it to the government on Chakshu (sancharsaathi.gov.in).',
};
// The government's own reporting for fraud calls and SMS (Chakshu, on Sanchar Saathi).
const CHAKSHU = 'https://sancharsaathi.gov.in/';

const families = (n) => `${n} ${n === 1 ? 'family has' : 'families have'}`;
const familyCount = (n) => (n === 1 ? '1 family' : `${n} families`);
// Reports needed before a number shows as confirmed: set in ai/guardrails.js.
const CONFIRMED_AT = NUMBER_CONFIRMED_AT;

/**
 * The first phone number in shared text ("+91 98123 45678", "098123-45678"),
 * or ''. Used when a number is shared into the app from SMS or WhatsApp.
 */
export function findNumber(text) {
  // (?<!\d): never the tail of a longer number ("1800 123 4567", a UPI reference).
  const m = String(text || '').match(/(?<![\d+])(?:\+?91[\s-]?|0)?[6-9](?:[\s-]?\d){9}(?![\s-]?\d)/);
  return m ? m[0].replace(/[\s-]/g, '') : '';
}

export function ReportNumber({ scamType, elderName, initial = '' }) {
  const [number, setNumber] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      setDone(await familyApi.reportNumber(number, scamType));
    } catch (err) {
      setError(ERR[err.code] || 'Couldn’t report it. Check the connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  if (done)
    return (
      <div className="num-result flagged" role="status">
        <b>
          <Icon name="check" /> {done.alreadyReported ? 'Already reported by your family.' : 'Flagged for every family.'}
        </b>
        <span>
          {families(done.families)} now reported <span className="mono">{done.masked}</span>. Anyone who checks it will be warned.
          {!done.confirmed && ` It shows as confirmed once ${CONFIRMED_AT} families report it.`}
        </span>
        <a className="small" href={CHAKSHU} target="_blank" rel="noreferrer">
          Also report it to the government (Chakshu, on Sanchar Saathi) →
        </a>
      </div>
    );

  return (
    <form className="num-form" onSubmit={submit}>
      <label htmlFor="scam-number" className="small muted">
        The number that called {elderName} (from their phone’s call history)
      </label>
      <div className="num-row">
        <input
          id="scam-number"
          type="tel"
          inputMode="tel"
          autoComplete="off"
          placeholder="+91 98765 43210"
          value={number}
          onChange={(e) => setNumber(e.target.value)}
        />
        <button type="submit" className="btn primary" disabled={busy || number.replace(/\D/g, '').length < 6}>
          {busy ? '…' : 'Flag it'}
        </button>
      </div>
      {error && <p className="error-msg">{error}</p>}
      <p className="note">Only a masked form is shown to others. The full number is never stored.</p>
    </form>
  );
}

/** `check`: the API call to use (the Partner console passes its own). */
export function CheckNumber({ check = familyApi.checkNumber, who = 'your parent' } = {}) {
  const [number, setNumber] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setResult(null);
    try {
      setResult(await check(number));
    } catch (err) {
      setError(ERR[err.code] || 'Couldn’t check it. Check the connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="num-form" onSubmit={submit}>
      <div className="num-row">
        <input
          type="tel"
          inputMode="tel"
          autoComplete="off"
          aria-label="Phone number to check"
          placeholder="Paste or type a number"
          value={number}
          onChange={(e) => {
            setNumber(e.target.value);
            setResult(null);
          }}
        />
        <button type="submit" className="btn primary" disabled={busy || number.replace(/\D/g, '').length < 6}>
          {busy ? '…' : 'Check'}
        </button>
      </div>
      {error && <p className="error-msg">{error}</p>}
      {result?.reported && (
        <div className="num-result danger" role="status">
          <b>
            ⚠️ Reported as a scam by {familyCount(result.families)}
            {result.confirmed ? '' : ' (not yet confirmed)'}
          </b>
          <span>
            <span className="mono">{result.masked}</span>
            {result.scamType ? ` · ${SCAM_TYPE_LABEL[result.scamType] || 'Scam'}` : ''} · last reported {timeAgo(result.lastAt)}
          </span>
          <span>
            {result.confirmed
              ? `Don’t call it back. If it calls ${who}, they should hang up.`
              : `${result.families === 1 ? 'One report is' : 'A few reports are'} a warning, not proof. Don’t call it back or share anything until you’re sure; it shows as confirmed once ${CONFIRMED_AT} families report it.`}
          </span>
        </div>
      )}
      {result?.tollFree && (
        <div className="num-result clear" role="status">
          <b>{result.masked} is a toll-free company number</b>
          <span>
            Official 1800 / 1860 lines can’t be flagged. Scammers can fake the caller ID, so if a call asks for an OTP or
            money, hang up and call the number printed on the bank card or passbook.
          </span>
        </div>
      )}
      {result && !result.reported && !result.tollFree && (
        <div className="num-result clear" role="status">
          <b>No reports yet for {result.masked}</b>
          <span>That doesn’t make it safe: never share an OTP or send money because a caller asks.</span>
        </div>
      )}
    </form>
  );
}
