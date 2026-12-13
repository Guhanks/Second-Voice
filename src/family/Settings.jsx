// Family app settings.
import { useEffect, useRef, useState } from 'react';
import { LANGS, LANG_CODES } from '../lib/languages.js';
import { familyApi } from '../lib/familyApi.js';
import { Icon, timeAgo } from './ui.jsx';
import PushSetup from './PushSetup.jsx';
import ProtectedCall from './ProtectedCall.jsx';
import PhoneLine from './PhoneLine.jsx';

const MAX_S = 30;

function VoiceRecorder({ state, refresh }) {
  const h = state.household;
  const [rec, setRec] = useState(null);
  const [secs, setSecs] = useState(0);
  const [msg, setMsg] = useState('');
  const audioRef = useRef(null);

  useEffect(() => () => rec?.stop(), [rec]);
  // Stop and free the playing clip when leaving the page.
  useEffect(
    () => () => {
      audioRef.current?.pause();
      if (audioRef.current?.src) URL.revokeObjectURL(audioRef.current.src);
    },
    [],
  );

  // Fetched with the sign-in header (never a token in the URL), then played.
  async function play() {
    audioRef.current?.pause();
    if (audioRef.current?.src) URL.revokeObjectURL(audioRef.current.src);
    const url = await familyApi.voiceAudio();
    if (!url) return setMsg('Could not load the recording. Check the connection.');
    audioRef.current = new Audio(url);
    audioRef.current.play().catch(() => setMsg('Could not play the recording.'));
  }

  const starting = useRef(false);
  async function start() {
    if (starting.current || rec) return; // a second tap while the mic prompt is open
    starting.current = true;
    setMsg('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const type = ['audio/webm', 'audio/mp4', 'audio/ogg'].find((t) => window.MediaRecorder?.isTypeSupported?.(t)) || '';
      const mr = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      const chunks = [];
      const t0 = Date.now();
      const tick = setInterval(() => {
        const s = Math.floor((Date.now() - t0) / 1000);
        setSecs(s);
        if (s >= MAX_S && mr.state === 'recording') mr.stop();
      }, 250);
      mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      mr.onstop = async () => {
        clearInterval(tick);
        stream.getTracks().forEach((t) => t.stop());
        setRec(null);
        const blob = new Blob(chunks, { type: (mr.mimeType || 'audio/webm').split(';')[0] });
        setMsg('Saving…');
        try {
          await familyApi.uploadVoice(blob);
          setMsg(`Saved. ${h.elderName} will hear it after a scam warning.`);
          refresh();
        } catch {
          setMsg('Could not save the recording.');
        }
      };
      mr.start();
      setSecs(0);
      setRec(mr);
      starting.current = false;
    } catch {
      starting.current = false;
      setMsg('Microphone not available. Allow microphone access and try again.');
    }
  }

  return (
    <div className="card-f" id="voice">
      <h2>Your voice for {h.elderName}</h2>
      <p className="muted small" style={{ marginTop: 0 }}>
        Up to 30 seconds, in your own voice. After a scam warning, Second Voice asks {h.elderName}: “Do you want to hear your
        family’s voice?” For example: “{h.elderName}, it’s me. Whatever they say, hang up and call me.”
      </p>
      {state.voice && !rec && (
        <div className="row" style={{ marginBottom: 10 }}>
          <button type="button" className="btn ghost" onClick={play}>
            <Icon name="play" /> Play
          </button>
          <span className="muted small grow">
            Recorded by {state.voice.by} · {timeAgo(state.voice.at)}
          </span>
          <button
            type="button"
            className="icon-btn"
            aria-label="Delete recording"
            onClick={async () => {
              try {
                await familyApi.deleteVoice();
                refresh();
              } catch {
                setMsg('Could not delete the recording. Check the connection and try again.');
              }
            }}
          >
            <Icon name="trash" />
          </button>
        </div>
      )}
      {!rec ? (
        <button type="button" className="btn amber block" onClick={start}>
          <Icon name="mic" /> {state.voice ? 'Record again' : 'Record my voice'}
        </button>
      ) : (
        <button type="button" className="btn danger block" onClick={() => rec.stop()}>
          <Icon name="stopSq" /> Stop · {MAX_S - secs}s left
        </button>
      )}
      {msg && <p className="small">{msg}</p>}
    </div>
  );
}

export default function Settings({ state, nav, refresh, onSignOut, onDeleted }) {
  const h = state.household;
  const [form, setForm] = useState({
    elderName: h.elderName,
    elderLang: h.elderLang,
    elderPhone: h.elderPhone || '',
    checkinBy: h.checkinBy,
    textScale: h.textScale || 1,
    myName: state.me.name,
    myPhone: state.me.phone || '',
  });
  const [saved, setSaved] = useState('');
  const [deleting, setDeleting] = useState(null); // null | 'ask' | 'busy' | 'error'
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  useEffect(() => {
    if (window.location.hash === '#voice') document.getElementById('voice')?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  async function save(e) {
    e.preventDefault();
    setSaved('');
    try {
      await familyApi.update({
        elderName: form.elderName,
        elderLang: form.elderLang,
        elderPhone: form.elderPhone,
        checkinBy: form.checkinBy,
        textScale: Number(form.textScale),
        me: { name: form.myName, phone: form.myPhone },
      });
      setSaved('Saved. Their phone picks this up next time it opens.');
      refresh();
    } catch (err) {
      setSaved(err.code === 'bad_time' ? 'Please pick a valid time.' : 'Could not save.');
    }
  }

  return (
    <div className="f-page">
      <div className="f-top">
        <h1 className="grow">Settings</h1>
      </div>

      <form className="card-f" onSubmit={save}>
        <h2>{h.elderName}</h2>
        <label className="field">
          <span>What you call them</span>
          <input value={form.elderName} onChange={set('elderName')} required />
        </label>
        <label className="field">
          <span>Language</span>
          <select value={form.elderLang} onChange={set('elderLang')}>
            {LANG_CODES.map((c) => (
              <option key={c} value={c}>
                {LANGS[c].native} ({LANGS[c].name})
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Their mobile number</span>
          <input value={form.elderPhone} onChange={set('elderPhone')} inputMode="tel" placeholder="98765 01234" />
        </label>
        <label className="field">
          <span>Text size on their phone</span>
          <select value={String(form.textScale)} onChange={set('textScale')}>
            <option value="1">Normal (already large)</option>
            <option value="1.15">Larger</option>
            <option value="1.3">Largest</option>
          </select>
        </label>
        <label className="field">
          <span>Daily check-in expected by</span>
          <div className="row">
            <input type="time" value={form.checkinBy} onChange={set('checkinBy')} disabled={!form.checkinBy} style={{ maxWidth: 160 }} />
            <label className="row small" style={{ gap: 6 }}>
              <input type="checkbox" checked={!!form.checkinBy} onChange={(e) => setForm((f) => ({ ...f, checkinBy: e.target.checked ? '11:00' : '' }))} />
              Remind me if they miss it
            </label>
          </div>
          <small>India time. If there’s no check-in by then, everyone in the family is notified once.</small>
        </label>
        <h2 style={{ marginTop: 18 }}>You</h2>
        <label className="field">
          <span>Your name</span>
          <input value={form.myName} onChange={set('myName')} required />
        </label>
        <label className="field">
          <span>Your mobile number</span>
          <input value={form.myPhone} onChange={set('myPhone')} inputMode="tel" />
          <small>Shown as a big “Call {form.myName || 'you'}” button on {form.elderName}’s phone.</small>
        </label>
        {saved && <p className={saved.startsWith('Saved') ? 'ok-msg' : 'error-msg'}>{saved}</p>}
        <button type="submit" className="btn primary block">
          Save
        </button>
      </form>

      <p className="section-title">Alerts on this phone</p>
      <PushSetup on={state.me.pushOn} />

      <p className="section-title">Voice</p>
      <VoiceRecorder state={state} refresh={refresh} />

      <p className="section-title">Family</p>
      <div className="card-f">
        {state.members.map((m) => (
          <div key={m.id} className="row" style={{ padding: '6px 0' }}>
            <span className="avatar" style={{ width: 36, height: 36, fontSize: 16 }}>
              {m.name.slice(0, 1).toUpperCase()}
            </span>
            <span className="grow">
              {m.name} {m.id === state.me.id && <span className="muted small">(you)</span>}
            </span>
          </div>
        ))}
      </div>

      <p className="section-title">{h.elderName}’s phone</p>
      <div className="card-f">
        {state.devices.length === 0 && <p className="muted" style={{ marginTop: 0 }}>Not connected yet.</p>}
        {state.devices.map((d) => (
          <div key={d.id} className="row" style={{ padding: '6px 0' }}>
            <Icon name="phone" />
            <span className="grow small">
              Connected {timeAgo(d.pairedAt)} · active {timeAgo(d.lastSeen)}
            </span>
            <button
              type="button"
              className="btn ghost"
              style={{ minHeight: 40, padding: '8px 12px' }}
              onClick={async () => {
                if (window.confirm(`Disconnect this phone? ${h.elderName} will stop sending you alerts from it.`)) {
                  await familyApi.removeDevice(d.id).catch(() => window.alert('Could not disconnect. Check the connection.'));
                  refresh();
                }
              }}
            >
              Disconnect
            </button>
          </div>
        ))}
        <button type="button" className="btn ghost block" style={{ marginTop: 8 }} onClick={() => nav('/family/connect')}>
          <Icon name="qr" /> Connect {state.devices.length ? 'another' : 'their'} phone
        </button>
      </div>

      {h.partner && (
        <>
          <p className="section-title">{h.partner.name}</p>
          <div className="card-f small">
            <p style={{ marginTop: 0 }}>
              Second Voice is offered to you by <b>{h.partner.name}</b>. They see totals, the types of scam calls and an
              anonymous feed of checks, never what was said, and never your family’s names or numbers. If you share,
              they also see {h.elderName}’s name with whether they checked in today.
            </p>
            <label className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
              <input
                type="checkbox"
                checked={h.partner.share}
                onChange={async (e) => {
                  await familyApi.update({ orgShare: e.target.checked }).catch(() => {});
                  refresh();
                }}
              />
              <span>
                Share {h.elderName}’s safety status with {h.partner.name}: whether they checked in today and if they need
                help.
              </span>
            </label>
          </div>
        </>
      )}

      <p className="section-title">Call Guard</p>
      <div className="card-f small">
        <p style={{ marginTop: 0 }}>
          During a call on speaker, {h.elderName} can tap <b>Listen to my call</b>. Second Voice listens only while that
          screen is open, saves nothing, and if it hears a scam it tells {h.elderName} to hang up.
        </p>
        <label className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
          <input
            type="checkbox"
            checked={h.guardSpeaks !== false}
            onChange={async (e) => {
              await familyApi.update({ guardSpeaks: e.target.checked }).catch(() => {});
              refresh();
            }}
          />
          <span>
            Also speak to the caller, in their language, to end the call politely: “Sorry, we are a little busy right now and
            can’t talk. Thank you, goodbye.”
          </span>
        </label>
      </div>
      <ProtectedCall elderName={h.elderName} />
      <PhoneLine elderName={h.elderName} />

      <p className="section-title">Privacy</p>
      <div className="card-f small">
        <p style={{ marginTop: 0 }}>
          You see a call’s details only when {h.elderName} says “yes, tell my family”. Otherwise you only see how many calls
          were checked. Phone calls are never recorded: Call Guard listens only while {h.elderName} has it open, and keeps
          nothing. Alerts and check-ins are deleted after 30 days; your voice message stays until you delete it.
        </p>
        <p>
          <b>Google’s AI.</b> To understand {h.elderName}, what they say to Second Voice (and, with Call Guard, the call on
          speaker) is sent to Google’s Gemini AI. Second Voice does not keep the audio. While Second Voice runs on Google’s
          free tier, Google may use it to improve its products.
        </p>
        <button
          type="button"
          className="btn ghost block"
          onClick={() =>
            window.confirm(
              `Sign out of this phone? To get back in, another family member sends you an invite link. ${
                state.members?.length > 1 ? '' : 'You are the only member: to remove your data, use “Delete everything” instead. '
              }`.trim(),
            ) && onSignOut()
          }
        >
          Sign out of this phone
        </button>
        {deleting === null ? (
          <button type="button" className="btn danger block" style={{ marginTop: 10 }} onClick={() => setDeleting('ask')}>
            <Icon name="trash" /> Delete everything
          </button>
        ) : (
          <div className="note" style={{ marginTop: 10 }} role="alertdialog" aria-label="Delete everything">
            <p style={{ marginTop: 0 }}>
              This deletes {h.elderName}’s family on Second Voice for <b>every member</b>: names, numbers, alerts,
              check-ins, your voice message, numbers you flagged, and the connection to {h.elderName}’s phone. It can’t be
              undone.
            </p>
            {deleting === 'error' && <p className="error-msg">Could not delete. Check the connection and try again.</p>}
            <div className="btn-row">
              <button type="button" className="btn ghost" onClick={() => setDeleting(null)} disabled={deleting === 'busy'}>
                Keep it
              </button>
              <button
                type="button"
                className="btn danger"
                id="delete-everything"
                disabled={deleting === 'busy'}
                onClick={async () => {
                  setDeleting('busy');
                  try {
                    await familyApi.deleteHousehold();
                    onDeleted?.();
                  } catch {
                    setDeleting('error');
                  }
                }}
              >
                {deleting === 'busy' ? 'Deleting…' : 'Yes, delete everything'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
