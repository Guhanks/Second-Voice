// First run of the Family app: who you are, who you're protecting, connect
// their phone, turn on alerts. About two minutes.
import { useEffect, useRef, useState } from 'react';
import { LANGS, LANG_CODES } from '../lib/languages.js';
import { familyApi } from '../lib/familyApi.js';
import { Icon } from './ui.jsx';
import Connect from './Connect.jsx';
import PushSetup from './PushSetup.jsx';
import VoiceInput from './VoiceInput.jsx';
import { chime, heardStopPhrase, heardWakeWord, listenForWakeWord, wakeSupported } from '../lib/wakeWord.js';
import { ASSISTANT } from '../../ai/assistant.js';

const FIELD_NAMES = { memberName: 'your name', phone: 'your number', elderName: 'what you call them', elderLang: 'their language', elderPhone: 'their number' };

const STEPS = ['welcome', 'details', 'connect', 'alerts'];

export default function Onboarding({ onSignedIn, onDone }) {
  const [step, setStep] = useState('welcome');
  const [form, setForm] = useState({ memberName: '', phone: '', elderName: '', elderLang: 'ta', elderPhone: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Voice sign-up: which fields were filled from speech, and which our checks want looked at.
  const [heard, setHeard] = useState(null); // { transcript, filled: Set, unsure: Set }
  const set = (k) => (e) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    setHeard((h) => (h ? { ...h, unsure: new Set([...h.unsure].filter((x) => x !== k)) } : h)); // edited = checked
  };
  const fromVoice = (out) => {
    const fields = Object.fromEntries(Object.entries(out.fields || {}).filter(([k, v]) => k in FIELD_NAMES && v));
    if (fields.elderLang && !LANGS[fields.elderLang]) delete fields.elderLang;
    setForm((f) => ({ ...f, ...fields }));
    setHeard((h) => ({
      transcript: out.transcript || '',
      filled: new Set([...(h?.filled || []), ...Object.keys(fields)]),
      unsure: new Set([...[...(h?.unsure || [])].filter((k) => !(k in fields)), ...(out.unsure || [])]),
      none: !Object.keys(fields).length,
    }));
  };
  // "Hey Saathi": on the details step, listen for the name; when it's said, chime and
  // start recording (it stops by itself when they finish). Paused while recording.
  const voiceRef = useRef(null);
  const [mic, setMic] = useState('idle'); // the VoiceInput's state
  const [wake, setWake] = useState('off'); // listening | denied | off
  useEffect(() => {
    if (step !== 'details' || mic !== 'idle' || busy || !wakeSupported()) return undefined;
    return listenForWakeWord({
      match: (t) => heardWakeWord(t) && !heardStopPhrase(t), // a late "Saathi over" doesn't start a new recording
      onState: setWake,
      onWake: () => {
        chime();
        setTimeout(() => voiceRef.current?.start(), 350); // let the recogniser free the mic
      },
    });
  }, [step, mic, busy]);
  const mark = (k) => (heard?.unsure.has(k) ? 'field voice-unsure' : heard?.filled.has(k) ? 'field voice-filled' : 'field');
  const missing = Object.keys(FIELD_NAMES).filter((k) => k !== 'elderLang' && !form[k]);
  const idx = STEPS.indexOf(step);

  // Opened from a partner's enrollment link (/family?org=CODE): a bank, care home...
  const orgCode = new URLSearchParams(window.location.search).get('org') || '';
  const [partner, setPartner] = useState(null); // { name, kind } | { invalid: true }
  const [orgShare, setOrgShare] = useState(true);
  useEffect(() => {
    if (!orgCode) return undefined;
    let stop = false;
    let tries = 0;
    const look = () =>
      familyApi.partner(orgCode).then(
        (p) => !stop && setPartner(p),
        (err) => {
          if (stop) return;
          if (err.status === 404) return setPartner({ invalid: true });
          // Server waking up (Render free plan) or no connection: keep the code, try again.
          if (++tries < 8) setTimeout(look, 4000);
        },
      );
    look();
    return () => {
      stop = true;
    };
  }, [orgCode]);
  // Sent unless the server said the code is unknown; it checks the code again on sign-up.
  const withPartner = orgCode && !partner?.invalid ? orgCode : undefined;

  async function create(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const out = await familyApi.createHousehold({ ...form, orgCode: withPartner, orgShare });
      onSignedIn(out.token);
      setStep('connect');
    } catch (err) {
      setError(
        err.code === 'names_required'
          ? 'Please fill in both names.'
          : err.code === 'partner_code_invalid'
            ? 'This enrollment link has expired. Please ask for a new link.'
            : 'Could not reach Second Voice. Check the connection and try again.',
      );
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
      {step !== 'welcome' && (
        <div className="steps" aria-label={`Step ${idx} of 3`}>
          {STEPS.slice(1).map((s, i) => (
            <span key={s} className={i < idx ? 'on' : ''} />
          ))}
        </div>
      )}

      {partner?.name && step !== 'connect' && step !== 'alerts' && (
        <div className="card-f partner-banner">
          <Icon name="shield" />
          <span>
            <b>Offered free by {partner.name}</b>
            <br />
            <span className="muted small">Your parent is protected by Second Voice through {partner.name}.</span>
            {partner.demo && (
              <>
                <br />
                <span className="muted small">
                  This is a demo partner: your family joins the demo, and everything in it is deleted after 30 days.
                </span>
              </>
            )}
          </span>
        </div>
      )}
      {partner?.invalid && step === 'welcome' && (
        <p className="muted small">This enrollment link has expired. You can still set up Second Voice yourself, for free.</p>
      )}

      {step === 'welcome' && (
        <>
          <div className="hero-f">
            <div className="glow" />
            <span className="badge" style={{ background: 'rgba(255,255,255,.16)', color: '#ffedd5' }}>
              For families of elders
            </span>
            <h1>Be there when a stranger calls your parent.</h1>
            <p>
              Your parent presses one button and asks out loud. Second Voice answers in their language, and you get a
              notification the moment something is wrong.
            </p>
          </div>
          <div className="card-f">
            <ul className="benefits">
              <li>
                <Icon name="shield" />
                <span>
                  <b>Scam check by voice</b>
                  <br />
                  <span className="muted small">Digital arrest, fake police, KYC, OTP: answered aloud in 13 Indian languages.</span>
                </span>
              </li>
              <li>
                <Icon name="bell" />
                <span>
                  <b>Free alerts on your phone</b>
                  <br />
                  <span className="muted small">No Telegram or WhatsApp needed. Only sent when your parent says yes.</span>
                </span>
              </li>
              <li>
                <Icon name="heart" />
                <span>
                  <b>Daily check-in</b>
                  <br />
                  <span className="muted small">They say how they feel; you're told if they're unwell or haven't checked in.</span>
                </span>
              </li>
              <li>
                <Icon name="book" />
                <span>
                  <b>Stories, like the radio</b>
                  <br />
                  <span className="muted small">Gentle folk tales in their language, each with a safety tip.</span>
                </span>
              </li>
            </ul>
          </div>
          <button type="button" className="btn amber block" onClick={() => setStep('details')}>
            Set up for my parent
          </button>
          <button
            type="button"
            className="btn ghost block"
            style={{ marginTop: 10 }}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError('');
              try {
                const out = await familyApi.demo(withPartner);
                onSignedIn(out.token);
                onDone();
              } catch {
                setError('Could not load the demo. Check the connection.');
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? 'Loading…' : '👀 See a demo family'}
          </button>
          {error && <p className="error-msg" style={{ marginTop: 10 }}>{error}</p>}
          <p className="muted small" style={{ textAlign: 'center', marginTop: 14 }}>
            Invited by a family member? Open the invite link they sent you.
          </p>
        </>
      )}

      {step === 'details' && (
        <form className="card-f" onSubmit={create}>
          <h2>About you and your parent</h2>
          <div className="voice-fill">
            <div className="voice-fill-row">
              <VoiceInput
                ref={voiceRef}
                stopPhrase
                onStateChange={setMic}
                lang="en"
                endpoint="/api/family/setup-fill"
                maxMs={60000}
                label="Say the details instead of typing"
                busyText="Filling in the form…"
                onResult={fromVoice}
                disabled={busy}
              />
              <span>
                <b>{wake === 'listening' ? `Say “Hey ${ASSISTANT.name}” and tell me` : 'Say it instead of typing'}</b>
                {wake === 'listening' && mic === 'idle' && <span className="wake-dot" aria-label={`Listening for ${ASSISTANT.name}`} />}
                <br />
                <span className="muted small">
                  {wake === 'listening' ? 'No need to tap. Or tap the mic.' : 'Tap the mic.'} When you’re done, say “Saathi over” or just stay quiet for 5 seconds. In any language: “I’m Priya, my number is 98765 43210. I call my mother Amma, she
                  speaks Tamil, her number is 98765 01234.”
                </span>
              </span>
            </div>
            {heard && (
              <p className="small voice-heard" role="status">
                {heard.none ? 'I couldn’t find any details in that. ' : 'Filled in from: '}
                <i>“{heard.transcript}”</i>
                {heard.unsure.size > 0 && (
                  <>
                    <br />
                    <b>Please check {[...heard.unsure].map((k) => FIELD_NAMES[k]).join(', ')}.</b>
                  </>
                )}
                {!heard.none && missing.length > 0 && (
                  <>
                    <br />
                    Still to add: {missing.map((k) => FIELD_NAMES[k]).join(', ')}. Say it, or type it.
                  </>
                )}
              </p>
            )}
          </div>
          <label className={mark('memberName')}>
            <span>Your name</span>
            <input value={form.memberName} onChange={set('memberName')} placeholder="Priya" autoComplete="given-name" required />
            <small>Your parent will hear it: “Shall I tell Priya?”</small>
          </label>
          <label className={mark('phone')}>
            <span>Your mobile number</span>
            <input value={form.phone} onChange={set('phone')} placeholder="98765 43210" inputMode="tel" autoComplete="tel" />
            <small>So your parent can call you with one big button.</small>
          </label>
          <label className={mark('elderName')}>
            <span>What do you call your parent?</span>
            <input value={form.elderName} onChange={set('elderName')} placeholder="Appa, Amma, Nani…" required />
          </label>
          <label className={mark('elderLang')}>
            <span>The language they speak</span>
            <select value={form.elderLang} onChange={set('elderLang')}>
              {LANG_CODES.map((c) => (
                <option key={c} value={c}>
                  {LANGS[c].native} ({LANGS[c].name})
                </option>
              ))}
            </select>
            <small>Only a starting point: Second Voice also recognises the language from their voice.</small>
          </label>
          <label className={mark('elderPhone')}>
            <span>Their mobile number (optional)</span>
            <input value={form.elderPhone} onChange={set('elderPhone')} placeholder="98765 01234" inputMode="tel" />
            <small>For the “Call {form.elderName || 'them'} now” button in alerts.</small>
          </label>
          {partner?.name && (
            <label className="row small share-consent">
              <input type="checkbox" checked={orgShare} onChange={(e) => setOrgShare(e.target.checked)} />
              <span>
                Let {partner.name} see {form.elderName || 'my parent'}’s safety status: whether they checked in today and if they
                need help. <span className="muted">Never what was said on a call. You can turn this off any time.</span>
              </span>
            </label>
          )}
          <p className="muted small">
            To understand {form.elderName || 'your parent'}, what they say to Second Voice is sent to Google’s Gemini AI.
            Second Voice keeps no recordings. You can delete everything any time in Settings.
          </p>
          {error && <p className="error-msg">{error}</p>}
          <button type="submit" className="btn primary block" disabled={busy}>
            {busy ? 'Creating…' : 'Continue'}
          </button>
        </form>
      )}

      {step === 'connect' && (
        <>
          <h2 style={{ margin: '4px 4px 12px' }}>Connect {form.elderName}’s phone</h2>
          <Connect elderName={form.elderName} initialDevices={0} onPaired={() => setStep('alerts')} />
          <button type="button" className="btn ghost block" onClick={() => setStep('alerts')}>
            I’ll do this later
          </button>
        </>
      )}

      {step === 'alerts' && (
        <>
          <h2 style={{ margin: '4px 4px 12px' }}>Get alerts on this phone</h2>
          <PushSetup />
          <button type="button" className="btn primary block" onClick={onDone}>
            Go to my dashboard
          </button>
        </>
      )}
    </div>
  );
}
