import { useEffect, useRef, useState } from 'react';
import { LANGS, LANG_CODES } from '../lib/languages.js';
import { t } from '../lib/i18n.js';
import { hasVoiceFor, speak } from '../lib/tts.js';
import { sttSupported } from '../lib/speech.js';
import { deleteVoice, loadVoice, playVoice, saveVoice } from '../lib/voiceStore.js';
import { sendAlert } from '../lib/api.js';

const MAX_RECORD_S = 30;

// Setup is for the family, done once, reached at /#setup. The elder never sees it.
export default function Setup({ settings, onSave }) {
  const [form, setForm] = useState(settings);
  const [msg, setMsg] = useState('');
  const [ttsOk, setTtsOk] = useState(null);
  const [hasRecording, setHasRecording] = useState(false);
  const [recording, setRecording] = useState(false);
  const [secs, setSecs] = useState(0);
  const recRef = useRef(null);
  const playRef = useRef(null);

  useEffect(() => {
    loadVoice().then((b) => setHasRecording(!!b));
    // Leaving Setup: stop any recording (frees the mic for the next session) and playback.
    return () => {
      const r = recRef.current;
      if (r?.mr.state === 'recording') r.mr.stop();
      clearInterval(r?.tick);
      playRef.current?.abort();
    };
  }, []);

  const playRecording = () => {
    playRef.current?.abort(); // never overlap two playbacks
    playRef.current = new AbortController();
    playVoice(playRef.current.signal);
  };
  useEffect(() => {
    hasVoiceFor(form.lang).then(setTtsOk);
  }, [form.lang]);

  const [keys, setKeys] = useState(null);
  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then(setKeys)
      .catch(() => setKeys({ unreachable: true }));
  }, []);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function startRecording() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      const mr = new MediaRecorder(stream);
      const chunks = [];
      mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      mr.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        clearInterval(recRef.current?.tick);
        setRecording(false);
        const blob = new Blob(chunks, { type: mr.mimeType || 'audio/webm' });
        await saveVoice(blob);
        setHasRecording(true);
        setMsg('Voice message saved on this phone only.');
      };
      mr.start();
      setSecs(0);
      setRecording(true);
      const startedAt = Date.now();
      const tick = setInterval(() => {
        const s = Math.floor((Date.now() - startedAt) / 1000);
        setSecs(s);
        if (s >= MAX_RECORD_S && mr.state === 'recording') mr.stop();
      }, 250);
      recRef.current = { mr, tick };
    } catch {
      setMsg('Could not use the microphone. Allow microphone access and try again.');
    }
  }

  const stopRecording = () => recRef.current?.mr.state === 'recording' && recRef.current.mr.stop();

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

  function save(e) {
    e.preventDefault();
    onSave(form);
    setMsg('Saved.');
  }

  return (
    <main className="setup">
      <h1>Second Voice: family setup</h1>
      <p className="muted">Do this once, on the elder's phone. They will only ever see the big button.</p>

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
              {!keys.telegram && ' (alerts use WhatsApp/SMS links)'}
            </div>
          </>
        )}
      </div>

      <form onSubmit={save}>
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

        <label>
          Their name (used in the alert)
          <input value={form.elderName} onChange={set('elderName')} placeholder="Appa / Ramesh" />
        </label>
        <label>
          Family contact's name (spoken: "Shall I tell …?")
          <input value={form.contactName} onChange={set('contactName')} placeholder="Priya" />
        </label>
        <label>
          Contact's Telegram chat ID
          <input value={form.chatId} onChange={set('chatId')} inputMode="numeric" placeholder="123456789" />
        </label>
        <p className="muted small">
          The contact sends /start to your bot, then gets their ID from @userinfobot. Leave empty to use TELEGRAM_CHAT_ID from
          the server.
        </p>
        <label>
          Contact's phone, with country code (WhatsApp/SMS fallback)
          <input value={form.phone} onChange={set('phone')} inputMode="tel" placeholder="91 98765 43210" />
        </label>

        <div className="row">
          <button type="submit">Save</button>
          <button type="button" onClick={testAlert}>
            Send test alert
          </button>
        </div>
      </form>

      <section>
        <h2>Trusted Voice</h2>
        <p className="muted">
          Record up to 30 seconds in your own voice, e.g. "Appa, it's me. Whatever they say, hang up and call me." It is played
          after a scam warning. It stays on this phone and is never uploaded.
        </p>
        <div className="row">
          {!recording ? (
            <button type="button" onClick={startRecording}>
              ● Record
            </button>
          ) : (
            <button type="button" className="danger" onClick={stopRecording}>
              ■ Stop ({MAX_RECORD_S - secs}s left)
            </button>
          )}
          {hasRecording && !recording && (
            <>
              <button type="button" onClick={playRecording}>
                ▶ Play
              </button>
              <button
                type="button"
                onClick={async () => {
                  await deleteVoice();
                  setHasRecording(false);
                }}
              >
                Delete
              </button>
            </>
          )}
        </div>
      </section>

      {msg && (
        <p className="msg" role="status">
          {msg}
        </p>
      )}
      <p>
        <a href="#">← Back to the big button</a>
      </p>
    </main>
  );
}
