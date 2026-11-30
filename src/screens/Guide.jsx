import { useEffect, useState } from 'react';
import { GOLDEN_RULES, HELPLINE, SCAMS } from '../lib/scams.js';
import { speak, stopSpeaking } from '../lib/tts.js';

// Guide tab: the scam calls that target elderly people in India, how to spot
// them, and what to do. Each card can be read aloud in the elder's language.
export default function Guide({ settings }) {
  const [open, setOpen] = useState(null);
  const [speaking, setSpeaking] = useState(null);

  useEffect(() => () => stopSpeaking(), []);

  async function readAloud(scam) {
    if (speaking === scam.id) {
      stopSpeaking();
      setSpeaking(null);
      return;
    }
    const lang = scam.say[settings.lang] ? settings.lang : 'en';
    setSpeaking(scam.id);
    await speak(scam.say[lang], lang, { mode: settings.voiceMode });
    setSpeaking((s) => (s === scam.id ? null : s));
  }

  return (
    <main className="page guide">
      <h1>Scam guide</h1>
      <p className="muted">The calls that most often target elderly people in India. Tap one to learn the signs; 🔊 reads it aloud.</p>

      <section className="rules">
        <h2>Three rules that stop almost every scam</h2>
        <ol>
          {GOLDEN_RULES.map((r) => (
            <li key={r.text}>
              <span className="rule-icon" aria-hidden="true">
                {r.icon}
              </span>
              {r.text}
            </li>
          ))}
        </ol>
      </section>

      <div className="scams">
        {SCAMS.map((s) => {
          const isOpen = open === s.id;
          return (
            <article key={s.id} className={`scam ${isOpen ? 'open' : ''}`}>
              <div className="scam-head">
                <button
                  type="button"
                  className="scam-toggle"
                  aria-expanded={isOpen}
                  onClick={() => setOpen(isOpen ? null : s.id)}
                >
                  <span className="scam-icon" aria-hidden="true">
                    {s.icon}
                  </span>
                  <span className="scam-title">{s.title}</span>
                  <span className="chev" aria-hidden="true">
                    {isOpen ? '−' : '+'}
                  </span>
                </button>
                <button
                  type="button"
                  className={`speak-btn ${speaking === s.id ? 'on' : ''}`}
                  aria-label={speaking === s.id ? 'Stop reading' : `Read aloud: ${s.title}`}
                  onClick={() => readAloud(s)}
                >
                  {speaking === s.id ? '■' : '🔊'}
                </button>
              </div>
              {isOpen && (
                <div className="scam-body">
                  <p>{s.hook}</p>
                  <h3>Warning signs</h3>
                  <ul>
                    {s.signs.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                  <h3>What to do</h3>
                  <ul className="do">
                    {s.act.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                </div>
              )}
            </article>
          );
        })}
      </div>

      <section className="helpline">
        <h2>Lost money or shared a PIN?</h2>
        <p className="muted">Act within the first hour: banks can often freeze the transfer.</p>
        <div className="row">
          {HELPLINE.canDial ? (
            <a className="action-btn primary" href={`tel:${HELPLINE.number}`}>
              📞 Call {HELPLINE.number}
            </a>
          ) : (
            <div className="action-btn info">📞 Helpline: {HELPLINE.number}</div>
          )}
          <a className="action-btn" href={HELPLINE.site} target="_blank" rel="noreferrer">
            Report at cybercrime.gov.in
          </a>
        </div>
      </section>
    </main>
  );
}
