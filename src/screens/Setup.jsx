import { useEffect, useState } from 'react';
import { LANGS, LANG_CODES } from '../lib/languages.js';
import { t } from '../lib/i18n.js';
import { hasVoiceFor, speak } from '../lib/tts.js';
import { sttSupported } from '../lib/speech.js';
import { sendAlert } from '../lib/api.js';
import { clearHistory } from '../lib/history.js';
import TrustedVoice from './TrustedVoice.jsx';

// Settings tab: everything the setup wizard asks, editable later, plus the
// server's key status. For the family; the elder only needs the Check tab.
export default function Setup({ settings, onSave, onRunWizard, profile, onUnpair }) {
  // Connected to the Family app: everything is managed from the family's phone.
  if (profile) return <PairedSettings profile={profile} onUnpair={onUnpair} />;
  return <LocalSetup settings={settings} onSave={onSave} onRunWizard={onRunWizard} />;
}

function PairedSettings({ profile, onUnpair }) {
  const names = (profile.family || []).map((f) => f.name).join(', ');
  return (
    <main className="page setup">
      <h1>Settings</h1>
      <section>
        <h2>Connected to family</h2>
        <p>
          This phone is looked after by <b>{names || 'your family'}</b> through the Second Voice Family app. Language, contacts,
          check-in time and the family voice message are all changed there.
        </p>
        <p className="muted small">
          Language: {LANGS[profile.elderLang]?.native} · Daily check-in {profile.checkinBy ? `by ${profile.checkinBy}` : 'reminders off'}
        </p>
      </section>
      <section>
        <h2>This phone</h2>
        <button
          type="button"
          className="secondary"
          onClick={() => {
            if (window.confirm('Disconnect this phone from the family? Alerts and check-ins will stop until it is connected again.')) onUnpair();
          }}
        >
          Disconnect this phone
        </button>
      </section>
    </main>
  );
}

function LocalSetup({ settings, onSave, onRunWizard }) {
  const [form, setForm] = useState(settings);
  const [msg, setMsg] = useState('');
  const [ttsOk, setTtsOk] = useState(null);
  const [hasRecording, setHasRecording] = useState(false);
  const [saved, setSaved] = useState(null); // null | 'ok' | 'failed', shown next to the Save button
  const [keys, setKeys] = useState(null);

  useEffect(() => {
    hasVoiceFor(form.lang).then(setTtsOk);
  }, [form.lang]);

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then(setKeys)
      .catch(() => setKeys({ unreachable: true }));
  }, []);

  const set = (k) => (e) => {
    setSaved(null); // an edit after saving is unsaved again
    setForm((f) => ({ ...f, [k]: e.target.value }));
  };

  function save(e) {
    e.preventDefault();
    setSaved(onSave(form) ? 'ok' : 'failed');
  }

  async function testAlert() {
    setMsg('Sending test…');
    const res = await sendAlert({
      settings: form,
      verdict: {
        risk: 'suspicious',
        scam_type: 'other',
        reason: 'TEST from Second Voice setup.',
        summary: 'This is a test message. No action needed.',
      },
      transcript: '',
    });
    if (res.ok) setMsg('Test alert sent. Check the family phone.');
    else if (res.error === 'not_configured')
      setMsg('Telegram is not configured on the server (TELEGRAM_BOT_TOKEN) or no chat ID is set. Alerts will fall back to WhatsApp/SMS links if a phone number is saved.');
    else setMsg(`Test failed (${res.error || 'unknown error'}). Did the family member send /start to the bot?`);
  }

  return (
    <main className="page setup">
      <h1>Settings</h1>
      <p className="muted">For the family. The elder only ever needs the big button.</p>

      <div className="msg keys">
        {keys == null && 'Checking server…'}
        {keys?.unreachable && 'Server not reachable.'}
        {keys && !keys.unreachable && (
          <>
            <div>
              GEMINI_API_KEY: <b>{keys.gemini ? 'set' : 'key not set'}</b>
              {!keys.gemini && ' (scam check uses the offline keyword check; no online voice)'}
            </div>
            <div>
              TELEGRAM_BOT_TOKEN: <b>{keys.telegram ? 'set' : 'key not set'}</b>
              {!keys.telegram && ' (alerts use WhatsApp/SMS links; no voice replies)'}
            </div>
          </>
        )}
      </div>

      <form onSubmit={save}>
        <h2>Language and voice</h2>
        <label>
          Language they speak
          <select value={form.lang} onChange={set('lang')}>
            {LANG_CODES.map((c) => (
              <option key={c} value={c}>
                {LANGS[c].native} ({LANGS[c].name})
              </option>
            ))}
          </select>
        </label>
        <p className="muted small">
          Speech recognition in this browser: {sttSupported() ? 'available' : 'NOT available (use Chrome)'} · Phone voice for{' '}
          {LANGS[form.lang].name}:{' '}
          {ttsOk == null ? '…' : ttsOk ? 'installed' : 'not installed, so the natural online voice will be used (needs internet)'}
        </p>

        <label>
          Voice
          <select value={form.voiceMode} onChange={set('voiceMode')}>
            <option value="auto">Phone voice when installed, otherwise natural online voice (works offline)</option>
            <option value="cloud">Always the natural online voice (warmer, needs internet)</option>
          </select>
        </label>
        <p className="muted small">
          <button
            type="button"
            className="inline"
            onClick={async () => {
              setMsg('Playing test…');
              const ok = await speak(t(form.lang, 'greet'), form.lang, { mode: form.voiceMode });
              setMsg(
                ok
                  ? 'Did you hear "What happened? Please tell me." in the chosen language? If yes, voice is working.'
                  : 'No voice could be played. Check the volume, and that GEMINI_API_KEY is set on the server.',
              );
            }}
          >
            ▶ Test voice
          </button>
          {form.lang === 'ur' && ' Note: the online voice does not support Urdu; Urdu needs the phone voice.'}
        </p>

        <h2>People</h2>
        <label>
          Their name (used in the alert)
          <input value={form.elderName} onChange={set('elderName')} placeholder="Appa / Ramesh" />
        </label>
        <label>
          Family contact's name (spoken: "Shall I tell …?")
          <input value={form.contactName} onChange={set('contactName')} placeholder="Priya" />
        </label>

        <h2>Alerts</h2>
        <label>
          Contact's Telegram chat ID
          <input value={form.chatId} onChange={set('chatId')} inputMode="numeric" placeholder="123456789" />
        </label>
        <p className="muted small">
          The contact sends /start to your bot, then gets their ID from @userinfobot. Leave empty to use TELEGRAM_CHAT_ID from
          the server; any other ID must be listed in TELEGRAM_ALLOWED_CHAT_IDS. With TELEGRAM_REPLIES=on, voice notes they
          send back to the bot are played to the elder.
        </p>
        <label>
          Contact's phone, with country code (call button, WhatsApp/SMS fallback)
          <input value={form.phone} onChange={set('phone')} inputMode="tel" placeholder="91 98765 43210" />
        </label>

        <div className="row">
          <button type="submit">Save</button>
          <button type="button" className="secondary" onClick={testAlert}>
            Send test alert
          </button>
        </div>
        {saved === 'ok' && (
          <p className="msg saved" role="status">
            ✓ Saved.{!hasRecording && ' Next, record the Trusted Voice message below.'}
          </p>
        )}
        {saved === 'failed' && (
          <p className="msg" role="alert">
            Could not save: this browser is blocking storage (private window?). Use a normal Chrome window.
          </p>
        )}
      </form>

      <section>
        <h2>Trusted Voice</h2>
        <p className="muted">
          Record up to 30 seconds in your own voice, e.g. "Appa, it's me. Whatever they say, hang up and call me." It is played
          after a scam warning when no live reply has come in. It stays on this phone and is never uploaded.
        </p>
        <TrustedVoice onChange={setHasRecording} onMessage={setMsg} />
      </section>

      <section>
        <h2>This device</h2>
        <div className="row">
          <button type="button" className="secondary" onClick={onRunWizard}>
            Run the setup wizard again
          </button>
          <button
            type="button"
            className="danger"
            onClick={() => {
              if (window.confirm('Delete the history of past checks on this device?')) {
                clearHistory();
                setMsg('History deleted.');
              }
            }}
          >
            Delete history
          </button>
        </div>
      </section>

      {msg && (
        <p className="msg" role="status">
          {msg}
        </p>
      )}
    </main>
  );
}
