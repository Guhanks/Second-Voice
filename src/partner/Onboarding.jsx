// Partner sign-up, or a one-tap demo partner (a made-up co-operative bank).
import { useState } from 'react';
import { ORG_KINDS, partnerApi } from '../lib/partnerApi.js';
import { Icon } from '../family/ui.jsx';

export default function Onboarding({ onSignedIn }) {
  const [form, setForm] = useState({ name: '', kind: 'bank', adminName: '' });
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function run(kind, fn) {
    setBusy(kind);
    setError('');
    try {
      onSignedIn((await fn()).token);
    } catch (err) {
      setError(err.code === 'names_required' ? 'Please fill in both names.' : 'Could not reach Second Voice. Check the connection and try again.');
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="p-onboard">
      <div className="p-onboard-copy">
        <span className="f-brand">
          <Icon name="shield" /> Second Voice <span className="muted">for Partners</span>
        </span>
        <h1>Protect every senior customer, in their own language.</h1>
        <p className="lead">
          Banks, insurers, care homes and NGOs enroll their elders. Each elder gets a voice scam check in 13 Indian
          languages and a daily check-in; their family gets alerts. You get a live picture of the scams hitting your
          people, without ever seeing what anyone said.
        </p>
        <ul className="benefits">
          <li>
            <Icon name="alert" />
            <span>
              <b>Scam Radar</b>
              <br />
              <span className="muted small">Which scams are rising this week, in which languages, so you warn people first.</span>
            </span>
          </li>
          <li>
            <Icon name="users" />
            <span>
              <b>Safety status</b>
              <br />
              <span className="muted small">Who missed today’s check-in or needs help. Only for families who agree to share.</span>
            </span>
          </li>
          <li>
            <Icon name="file" />
            <span>
              <b>Monthly impact report</b>
              <br />
              <span className="muted small">Scams caught, families alerted, check-in rate: ready for your board or CSR report.</span>
            </span>
          </li>
        </ul>
        <div className="p-pricing">
          <div>
            <b>Pilot</b>
            <span>Free for 90 days</span>
          </div>
          <div>
            <b>Banks &amp; insurers</b>
            <span>₹10 per protected elder / month</span>
          </div>
          <div>
            <b>Care homes &amp; NGOs</b>
            <span>₹1,500 per site / month</span>
          </div>
        </div>
        <p className="muted small">Always free for elders and their families.</p>
      </div>

      <div className="p-onboard-form">
        <button type="button" className="btn amber block" disabled={!!busy} onClick={() => run('demo', partnerApi.demo)}>
          {busy === 'demo' ? 'Building a demo bank with 40 elders…' : '👀 See a demo partner'}
        </button>
        <p className="muted small" style={{ textAlign: 'center' }}>
          A made-up co-operative bank with 40 elders and a month of activity.
        </p>
        <form
          className="card-f"
          onSubmit={(e) => {
            e.preventDefault();
            run('create', () => partnerApi.createOrg(form));
          }}
        >
          <h2>Start a free pilot</h2>
          <label className="field">
            <span>Organisation</span>
            <input value={form.name} onChange={set('name')} placeholder="Sunrise Senior Living" required />
          </label>
          <label className="field">
            <span>Type</span>
            <select value={form.kind} onChange={set('kind')}>
              {Object.entries(ORG_KINDS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Your name</span>
            <input value={form.adminName} onChange={set('adminName')} placeholder="Asha" required />
          </label>
          {error && <p className="error-msg">{error}</p>}
          <button type="submit" className="btn primary block" disabled={!!busy}>
            {busy === 'create' ? 'Creating…' : 'Create my console'}
          </button>
        </form>
      </div>
    </div>
  );
}
