import { useState } from 'react';
import { LANGS, LANG_CODES } from '../lib/languages.js';
import { sendAlert } from '../lib/api.js';
import TrustedVoice from './TrustedVoice.jsx';
import { ShieldIcon } from './icons.jsx';

const STEPS = ['Welcome', 'Language', 'People', 'Alerts', 'Voice', 'Done'];

// First-launch setup for the family, one question per screen.
// Everything is optional: "Skip" always leads to a working app.
export default function Wizard({ settings, onSave, onFinish, onConnect }) {
  const [step, setStep] = useState(0);
  const [form, setForm] = useState(settings);
  const [msg, setMsg] = useState('');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const next = () => {
    onSave(form);
    setMsg('');
    setStep((s) => Math.min(s + 1, STEPS.length - 1));
  };
  const back = () => {
    setMsg('');
    setStep((s) => Math.max(s - 1, 0));
  };
  const finish = () => {
    onSave(form);
    onFinish();
  };

  async function testAlert() {
    setMsg('Sending test…');
    const res = await sendAlert({
      settings: form,
      verdict: { risk: 'suspicious', scam_type: 'other', reason: 'TEST from Second Voice setup.', summary: 'Test message.' },
      transcript: '',
    });
    setMsg(
      res.ok
        ? '✓ Test alert sent. Check Telegram on the family phone.'
        : res.error === 'not_configured'
          ? 'Telegram is not set up on the server yet. You can still continue: alerts will use WhatsApp/SMS links.'
          : `Test failed (${res.error}). Has the family member sent /start to the bot?`,
    );
  }

  return (
    <main className="page wizard">
      <ol className="steps" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
        {STEPS.map((s, i) => (
          <li key={s} className={i === step ? 'now' : i < step ? 'done' : ''} aria-current={i === step ? 'step' : undefined}>
            <span className="sr-only">{s}</span>
          </li>
        ))}
      </ol>

      {step === 0 && (
        <section className="wiz-card">
          <ShieldIcon className="wiz-hero" />
          <h1>Welcome to Second Voice</h1>
          <p>
            A second opinion during a scary phone call. Your parent presses one big button, says what is happening, and hears
            right away whether it is a scam. With their permission, you get an alert and can reply with your voice.
          </p>
          <p className="muted">Setup is done once, by the family.</p>
          <p className="muted small">
            <b>Privacy:</b> to understand your parent, what they say to Second Voice is sent to Google’s Gemini AI. Second
            Voice keeps no recordings, and phone calls are heard only while they have <b>Listen to my call</b> open. On
            Google’s free tier, Google may use it to improve its products.
          </p>
          {onConnect && (
            <div className="wiz-choice">
              <button type="button" className="primary" onClick={onConnect}>
                My family will connect this phone
              </button>
              <p className="muted small">
                Recommended. In the <b>Second Voice Family</b> app on their phone, they tap <b>Connect phone</b> and show a QR
                code. Alerts, check-ins and messages then work automatically.
              </p>
            </div>
          )}
        </section>
      )}

      {step === 1 && (
        <section className="wiz-card">
          <h1>Which language do they speak?</h1>
          <p className="muted">Second Voice listens and answers in this language.</p>
          <div className="lang-grid" role="radiogroup">
            {LANG_CODES.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={form.lang === c}
                className={`lang-tile ${form.lang === c ? 'on' : ''}`}
                onClick={() => setForm((f) => ({ ...f, lang: c }))}
              >
                <span className="lang-native" lang={LANGS[c].bcp47}>
                  {LANGS[c].native}
                </span>
                <span className="lang-name">{LANGS[c].name}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {step === 2 && (
        <section className="wiz-card setup">
          <h1>Who is who?</h1>
          <label>
            Their name or what you call them
            <input value={form.elderName} onChange={set('elderName')} placeholder="Appa / Amma / Ramesh" autoFocus />
          </label>
          <label>
            Your name (they will hear: "Shall I tell …?")
            <input value={form.contactName} onChange={set('contactName')} placeholder="Priya" />
          </label>
          <p className="muted small">Without your name, Second Voice cannot offer to alert you.</p>
        </section>
      )}

      {step === 3 && (
        <section className="wiz-card setup">
          <h1>How should we reach you?</h1>
          <label>
            Your phone, with country code
            <input value={form.phone} onChange={set('phone')} inputMode="tel" placeholder="91 98765 43210" />
          </label>
          <p className="muted small">
            Used for the big “Call” button and to send you the alert by WhatsApp or SMS from this phone. For automatic alerts on
            your phone, use the Second Voice Family app instead.
          </p>
          <details className="advanced">
            <summary>Advanced: Telegram bot</summary>
            <ol className="howto">
              <li>Open Telegram and send /start to the Second Voice bot.</li>
              <li>Get your chat ID from @userinfobot and paste it below.</li>
            </ol>
            <label>
              Your Telegram chat ID
              <input value={form.chatId} onChange={set('chatId')} inputMode="numeric" placeholder="123456789" />
            </label>
            <div className="row">
              <button type="button" className="secondary" onClick={testAlert}>
                Send a test alert
              </button>
            </div>
          </details>
        </section>
      )}

      {step === 4 && (
        <section className="wiz-card setup">
          <h1>Record a calm message</h1>
          <p>
            Up to 30 seconds, in your own voice. For example: <i>"Appa, it's me. Whatever they say, hang up and call me."</i>
          </p>
          <p className="muted small">
            Played after a scam warning if you have not replied yet. It stays on this phone and is never uploaded. You can also
            reply live: voice notes you send to the bot after an alert are played to them.
          </p>
          <TrustedVoice onMessage={setMsg} />
        </section>
      )}

      {step === 5 && (
        <section className="wiz-card">
          <ShieldIcon className="wiz-hero ok" />
          <h1>All set</h1>
          <ul className="summary">
            <li>
              Language: <b>{LANGS[form.lang].native}</b>
            </li>
            <li>
              Alerts go to: <b>{form.contactName || 'nobody yet'}</b>
              {form.chatId ? ' on Telegram' : form.phone ? ' by WhatsApp/SMS' : ''}
            </li>
          </ul>
          <p className="muted">Show them the big button. Everything else can be changed later in Settings.</p>
        </section>
      )}

      {msg && (
        <p className="msg" role="status">
          {msg}
        </p>
      )}

      <div className="wiz-nav">
        {step > 0 && step < STEPS.length - 1 && (
          <button type="button" className="secondary" onClick={back}>
            Back
          </button>
        )}
        {step === 0 && (
          <button type="button" className="secondary" onClick={finish}>
            Skip, just try it
          </button>
        )}
        {step < STEPS.length - 1 ? (
          <button type="button" className="primary" onClick={next}>
            {step === 0 ? 'Start setup' : step === 4 ? 'Next' : 'Continue'}
          </button>
        ) : (
          <button type="button" className="primary" onClick={finish}>
            Go to the big button
          </button>
        )}
      </div>
    </main>
  );
}
