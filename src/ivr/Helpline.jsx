// Feature-phone helpline SIMULATOR (/ivr), opened from a demo partner's console.
//
// Many elders have a basic phone, or won't open an app in a panic. In production a
// partner's toll-free number reaches a telephony provider (or the bank's SIP trunk),
// which streams the caller's audio to the same /api/listen and sends keypad presses
// and the caller ID to the server. Here the browser plays that phone line:
//  - the laptop mic is the caller; the audio is cut to telephone quality (8 kHz,
//    8-bit mu-law, audio.js telephoneLine) before the AI hears it
//  - answers are keypad presses (1 = yes, 2 = no, # = done speaking)
//  - the caller is picked from the partner's enrolled elders, in place of caller ID
// The verdict, the golden-hour question, the family alert and the Scam Radar are the
// real ones (server/ivr.js). Demo partners only. Nothing dials out.
import { useEffect, useRef, useState } from 'react';
import { t } from '../lib/i18n.js';
import { LANGS, isLang } from '../lib/languages.js';
import { applyKeywordFloor, listenAudio } from '../lib/api.js';
import { record, releaseMic } from '../lib/recorder.js';
import { telephoneLine } from '../lib/audio.js';
import { speak, stopSpeaking } from '../lib/tts.js';
import { partnerApi, partnerToken } from '../lib/partnerApi.js';
import { SCAM_TYPE_LABEL } from '../lib/history.js';
import './ivr.css';

const KEYS = [
  ['1', ''], ['2', 'ABC'], ['3', 'DEF'],
  ['4', 'GHI'], ['5', 'JKL'], ['6', 'MNO'],
  ['7', 'PQRS'], ['8', 'TUV'], ['9', 'WXYZ'],
  ['*', ''], ['0', '+'], ['#', ''],
];
// Keypad tones (DTMF): the low and high frequency of each key.
const DTMF = {
  1: [697, 1209], 2: [697, 1336], 3: [697, 1477], 4: [770, 1209], 5: [770, 1336], 6: [770, 1477],
  7: [852, 1209], 8: [852, 1336], 9: [852, 1477], '*': [941, 1209], 0: [941, 1336], '#': [941, 1477],
};
const VERDICT_FIELDS = ['risk', 'scam_type', 'reason', 'summary', 'spoken_reply', 'reply_language', 'model', 'trace'];
// The server's model race in one log line: "3.6-flash timeout 14.0 s, 3.8-flash won 2.1 s".
const raceText = (race) =>
  (race?.attempts || []).map((a) => `${a.model.replace(/^gemini-/, '')} ${a.outcome} ${((a.ms || 0) / 1000).toFixed(1)} s`).join(', ');
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]));

let audioCtx = null;
function tone(freqs, ms, gain = 0.06) {
  try {
    audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
    const end = audioCtx.currentTime + ms / 1000;
    for (const f of freqs) {
      const osc = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      g.gain.value = gain;
      osc.frequency.value = f;
      osc.connect(g).connect(audioCtx.destination);
      osc.start();
      osc.stop(end);
    }
  } catch {
    /* no sound is fine */
  }
}
const sleep = (ms, signal) =>
  new Promise((resolve) => {
    const id = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => (clearTimeout(id), resolve()), { once: true });
  });
const secs = (ms) => `${(ms / 1000).toFixed(1)} s`;

export default function Helpline() {
  const [callers, setCallers] = useState(null);
  const [org, setOrg] = useState('');
  const [error, setError] = useState('');
  const [caller, setCaller] = useState('');
  const [phase, setPhase] = useState('idle');
  const [lcd, setLcd] = useState({ title: 'Second Voice', lines: ['Helpline (demo line)'] });
  const [log, setLog] = useState([]);
  const [elapsed, setElapsed] = useState(0);
  const keyWaiter = useRef(null);
  const hashRef = useRef(null);
  const ctlRef = useRef(null);

  useEffect(() => {
    if (!partnerToken()) return setError('signin');
    partnerApi
      .ivrCallers()
      .then((r) => {
        setCallers(r.callers);
        setOrg(r.org);
        setCaller(r.callers[0]?.id || '');
      })
      .catch((e) => setError(e.status === 403 ? 'demo_only' : e.status === 401 ? 'signin' : 'load'));
    return () => hangUp(false);
  }, []);

  // Call timer, as on a phone's screen.
  const live = phase !== 'idle' && phase !== 'ended';
  useEffect(() => {
    if (!live) return undefined;
    const start = Date.now();
    const id = setInterval(() => setElapsed(Date.now() - start), 500);
    return () => clearInterval(id);
  }, [live]);

  // A laptop keyboard works as the keypad too.
  useEffect(() => {
    const onKey = (e) => {
      if (e.target.closest?.('select, input, textarea')) return;
      if (/^[0-9#*]$/.test(e.key)) press(e.key);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const addLog = (text, tone_ = '') => setLog((l) => [...l, { text, tone: tone_, at: Date.now() }]);
  const show = (title, ...lines) => setLcd({ title, lines });

  function press(k) {
    tone(DTMF[k], 140);
    if (k === '#' && hashRef.current) return hashRef.current();
    if (keyWaiter.current && (k === '1' || k === '2')) {
      const answer = keyWaiter.current;
      keyWaiter.current = null;
      stopSpeaking(); // a key press cuts the prompt short, as on a real helpline
      answer(k === '1' ? 'yes' : 'no');
    }
  }

  function hangUp(beep = true) {
    if (!ctlRef.current) return;
    ctlRef.current.abort();
    ctlRef.current = null;
    keyWaiter.current?.(null);
    keyWaiter.current = null;
    hashRef.current = null;
    stopSpeaking();
    releaseMic();
    if (beep) tone([480, 620], 300);
    setPhase('ended');
    show('Call ended', 'Press the green key to call again');
  }

  async function call() {
    const who = callers?.find((c) => c.id === caller);
    if (!who || ctlRef.current) return;
    const ctl = new AbortController();
    ctlRef.current = ctl;
    const { signal } = ctl;
    let lang = isLang(who.lang) ? who.lang : 'hi';
    const say = async (text) => {
      if (!signal.aborted) await speak(text, lang, { signal });
    };
    const withPatience = async (promise) => {
      let timer;
      const remind = () => {
        if (signal.aborted) return;
        say(t(lang, 'stillChecking'));
        timer = setTimeout(remind, 10000);
      };
      timer = setTimeout(remind, 6000);
      try {
        return await promise;
      } finally {
        clearTimeout(timer);
      }
    };
    // A yes/no question answered on the keypad: 1 = yes, 2 = no. Asked twice at most.
    const askKey = async (question) => {
      for (let i = 0; i < 2 && !signal.aborted; i++) {
        setPhase('ask');
        show(question, '1 = Yes     2 = No');
        const key = new Promise((resolve) => (keyWaiter.current = resolve));
        const spoken = say(`${question} ${t(lang, 'ivrKeys')}`).then(() => Promise.race([key, sleep(20000, signal).then(() => null)]));
        const answer = await Promise.race([key, spoken]);
        keyWaiter.current = null;
        if (answer) {
          addLog(`Keypad ${answer === 'yes' ? '1 (yes)' : '2 (no)'}`);
          return answer;
        }
      }
      return null;
    };

    setLog([]);
    setElapsed(0);
    addLog(`Caller ID: ${who.name} (${LANGS[lang]?.name || lang}), enrolled with ${org}`);
    setPhase('ringing');
    show('Calling…', '1800 SECOND VOICE');
    for (let i = 0; i < 2 && !signal.aborted; i++) {
      tone([440, 480], 1000, 0.04);
      await sleep(1600, signal);
    }
    if (signal.aborted) return;
    setPhase('connected');
    show('Connected', 'Second Voice helpline');
    await say(t(lang, 'ivrWelcome'));

    // 1. The caller describes the call; # (or 3 s of quiet) ends it.
    let heard = null;
    let started = 0;
    for (let attempt = 0; attempt < 2 && !heard && !signal.aborted; attempt++) {
      if (attempt) await say(t(lang, 'repeat'));
      setPhase('listening');
      show(t(lang, 'listening'), '#  = done');
      const done = new AbortController();
      hashRef.current = () => done.abort();
      const rec = await record({ signal, done: done.signal, silenceMs: 3000, maxWaitMs: 20000, maxTotalMs: 60000 });
      hashRef.current = null;
      if (signal.aborted) return;
      if (rec.status === 'denied' || rec.status === 'unsupported') {
        addLog('No microphone: keypad questions instead', 'warn');
        break;
      }
      if (rec.status !== 'ok') continue;
      // The recorder hands over a WAV Blob; the phone line works on its bytes.
      const wav = telephoneLine(new Uint8Array(await rec.wav.arrayBuffer()));
      addLog(`Heard ${secs(((wav.length - 44) / 2 / 8000) * 1000)}, sent as phone-line audio: 8 kHz, 8-bit mu-law`);
      setPhase('checking');
      show(t(lang, 'checking'));
      started = performance.now();
      const r = await withPatience(listenAudio(wav, { mode: 'describe', lang, signal }));
      if (signal.aborted) return;
      if (r.ok && r.body.clarity === 'clear' && r.body.transcript?.trim().length >= 2) heard = r.body;
      else
        addLog(
          r.ok ? 'Not clear enough: asked again' : `AI unreachable (${r.error}${r.race ? `: ${raceText(r.race)}` : ''}): asked again`,
          'warn',
        );
    }
    if (signal.aborted) return;

    // 2. Verdict: the same AI and safety rules as the app, or keypad questions if it failed.
    let verdict;
    let transcript = '';
    if (heard) {
      transcript = heard.transcript.trim();
      if (isLang(heard.language)) lang = heard.language;
      verdict = applyKeywordFloor(pick(heard, VERDICT_FIELDS), transcript, lang, 'voice');
      if (isLang(verdict.reply_language)) lang = verdict.reply_language;
      addLog(
        `Verdict in ${secs(performance.now() - started)}: ${t('en', `label_${verdict.risk}`)}` +
          `${verdict.risk !== 'safe' ? ` · ${SCAM_TYPE_LABEL[verdict.scam_type] || 'other'}` : ''} · ${LANGS[lang]?.name || lang}` +
          `${verdict.model ? ` · ${verdict.model}` : ''}`,
        verdict.risk,
      );
      // The same rules in code as the app; the log shows which fired (never the words).
      const tr = heard.trace;
      if (tr) {
        const fired = [
          ...(tr.rules || []).filter((x) => x.result === 'raised').map((x) => x.id),
          ...(verdict.kw?.applied ? ['keyword_floor'] : []),
        ];
        addLog(
          `Trace: ${raceText(tr.race)}${Number.isFinite(tr.costInr) ? ` · ≈₹${tr.costInr.toFixed(2)} at paid price` : ''} · rules fired: ${fired.join(', ') || 'none'}`,
        );
      }
    } else {
      const answers = [];
      for (const key of ['q1', 'q2', 'q3']) answers.push(await askKey(t(lang, key)));
      if (signal.aborted) return;
      const yes = answers.filter((a) => a === 'yes').length;
      const risk = yes === 3 ? 'scam' : yes >= 1 || answers.includes(null) ? 'suspicious' : 'safe';
      const reply = { scam: 'fbScam', suspicious: 'fbSuspicious', safe: 'fbSafe' }[risk];
      verdict = { risk, scam_type: 'other', reason: `Keypad answers: ${yes} of 3 red flags.`, summary: 'Answered three keypad questions on the helpline.', spoken_reply: t(lang, reply) };
      addLog(`Verdict from keypad questions: ${t('en', `label_${risk}`)}`, risk);
    }
    partnerApi.ivrCheck({
      householdId: who.id,
      risk: verdict.risk,
      scamType: verdict.scam_type,
      language: lang,
      latencyMs: started ? Math.round(performance.now() - started) : undefined,
    });
    addLog('Your Scam Radar and live feed were updated (a count, no words)');
    setPhase('verdict');
    show(t(lang, `label_${verdict.risk}`), verdict.risk !== 'safe' ? SCAM_TYPE_LABEL[verdict.scam_type] || '' : '');
    await say(verdict.spoken_reply);

    // 3. Golden hour and the family, on the keypad.
    if (verdict.risk !== 'safe' && !signal.aborted) {
      let atRisk = false;
      if (verdict.risk === 'scam') {
        atRisk = (await askKey(t(lang, 'askShared'))) === 'yes';
        if (atRisk) {
          partnerApi.ivrAtRisk({ householdId: who.id, scamType: verdict.scam_type, language: lang });
          addLog('Golden hour: a code or app had already gone. Counted as Money at risk', 'scam');
        }
      }
      if (signal.aborted) return;
      let told = false;
      if ((await askKey(t(lang, atRisk ? 'ivrAskTellUrgent' : 'ivrAskTell'))) === 'yes') {
        show('Sending…');
        try {
          const res = await partnerApi.ivrAlert({
            householdId: who.id,
            verdict: pick(verdict, ['risk', 'scam_type', 'reason', 'summary']),
            transcript,
            language: lang,
            moneyAtRisk: atRisk,
          });
          told = res?.ok === true;
          addLog(told ? `Family alerted${atRisk ? ', marked urgent' : ''}: push + live, "called the helpline"` : 'No family phone reachable', told ? 'safe' : 'warn');
        } catch {
          addLog('Family alert could not be sent', 'warn');
        }
        if (signal.aborted) return;
        await say(t(lang, told ? 'ivrSent' : 'ivrNotSent'));
      }
      if (atRisk && !signal.aborted) {
        const steps = [t(lang, 'gh1'), t(lang, 'gh2'), told ? t(lang, 'ivrGhFamily') : t(lang, 'ghAlone'), t(lang, 'gh3')];
        setPhase('steps');
        for (const [i, step] of steps.entries()) {
          show(`${t(lang, 'ghTitle')}`, `${i + 1}. ${step}`);
          await say(step);
          if (signal.aborted) return;
        }
      }
    }
    if (signal.aborted) return;
    show('Second Voice', t(lang, 'ivrBye'));
    await say(t(lang, 'ivrBye'));
    hangUp();
  }

  if (error)
    return (
      <main className="ivr-page">
        <div className="ivr-note">
          <h1>Phone helpline simulator</h1>
          <p>
            {error === 'demo_only'
              ? 'The simulator works for demo partners only: a real line connects through your telephony provider.'
              : error === 'signin'
                ? 'Open the simulator from a demo partner console.'
                : 'Could not load. Check the connection and reload.'}
          </p>
          <a className="ivr-link" href="/partner">
            Go to the Partner console
          </a>
        </div>
      </main>
    );

  const clock = `${Math.floor(elapsed / 60000)}:${String(Math.floor(elapsed / 1000) % 60).padStart(2, '0')}`;
  return (
    <main className="ivr-page">
      <section className="ivr-phone" aria-label="Feature phone">
        <div className="ivr-speaker" />
        <div className={`ivr-lcd ${phase}`} role="status" aria-live="polite">
          <div className="ivr-lcd-bar">
            <span>▂▄▆█</span>
            <span>{live ? clock : 'Second Voice'}</span>
            <span>▮▮▮</span>
          </div>
          <b className="ivr-lcd-title">{lcd.title}</b>
          {lcd.lines.map((line) => (
            <span key={line} className="ivr-lcd-line">
              {line}
            </span>
          ))}
          {phase === 'listening' && <span className="ivr-rec">● REC</span>}
        </div>
        <div className="ivr-calls">
          <button
            type="button"
            className="ivr-call"
            // Never a frozen phone: anything unexpected ends the call and says why.
            onClick={() =>
              call().catch((err) => {
                addLog(`Line error: ${err?.message || err}`, "warn");
                hangUp();
              })
            }
            disabled={live || !caller}
            aria-label="Call the helpline"
          >
            📞
          </button>
          <button type="button" className="ivr-end" onClick={() => hangUp()} disabled={!live} aria-label="Hang up">
            <span aria-hidden="true">📞</span>
          </button>
        </div>
        <div className="ivr-keypad">
          {KEYS.map(([k, sub]) => (
            <button key={k} type="button" className="ivr-key" onClick={() => press(k)} aria-label={`Key ${k}`}>
              <b>{k}</b>
              <small>{sub}</small>
            </button>
          ))}
        </div>
      </section>

      <section className="ivr-side">
        <div className="ivr-note">
          <span className="ivr-badge">Simulator · demo line, not a real number</span>
          <h1>Feature-phone helpline</h1>
          <p>
            For elders on a basic phone. In production, your toll-free number reaches a telephony provider or your own
            SIP trunk, which streams the caller’s voice to the same Second Voice API and passes the keypad presses and
            the caller ID.
          </p>
          <p>
            Here the laptop plays that phone line: the microphone is the caller, the audio is cut to phone quality (8
            kHz, 8-bit) before the AI hears it, and answers are keypad presses. The verdict, the family alert and your
            Scam Radar are the real ones. Nothing dials out.
          </p>
          <label className="ivr-caller">
            Caller ID (simulated)
            <select value={caller} onChange={(e) => setCaller(e.target.value)} disabled={live || !callers?.length}>
              {(callers || []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {LANGS[c.lang]?.name || c.lang}
                </option>
              ))}
            </select>
          </label>
          <p className="ivr-hint">Press the green key, speak, then press # (or wait 3 s). 1 = yes, 2 = no. The laptop keys work too.</p>
        </div>
        <ol className="ivr-log" aria-label="What happened on the line">
          {log.map((l) => (
            <li key={`${l.at}-${l.text}`} className={l.tone}>
              {l.text}
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}
