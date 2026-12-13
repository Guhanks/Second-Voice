import { t } from '../lib/i18n.js';
import { SCAMS } from '../lib/scams.js';
import { speak } from '../lib/tts.js';
import { telHref } from '../lib/http.js';
import { traceLines } from '../lib/trace.js';
import { DEBUG } from '../lib/debug.js';
import TechTrace from './TechTrace.jsx';
import YesNo from './YesNo.jsx';
import { AlertIcon, CheckIcon, HeartIcon, PhoneIcon, SendIcon, ShieldIcon, StopIcon } from './icons.jsx';

const VERDICT_ICON = { scam: StopIcon, suspicious: AlertIcon, safe: ShieldIcon };

// The AI's scam types that share a guide entry.
const GUIDE_FOR = { fake_authority: 'digital_arrest', refund_cashback: 'lottery_prize' };
/** The scam-guide entry for this verdict, for the "remember for next time" card. */
export function lessonFor(scamType) {
  const id = GUIDE_FOR[scamType] || scamType;
  return SCAMS.find((s) => s.id === id) || null;
}

// Result: verdict in one word, the spoken reply in very large text,
// then the consent question and alert status.
export default function Result({ lang, ui, verdict, alert, asking, onAnswer, onHome, emergencyCalls = false, settings }) {
  if (!verdict) return null;
  const callHref = telHref(settings?.phone);
  const contact = settings?.contactName?.trim();
  const Icon = VERDICT_ICON[verdict.risk] || AlertIcon;
  return (
    <main className={`screen result risk-${verdict.risk}`}>
      <header className="verdict-band">
        <Icon className="verdict-icon" />
        <h1 className="verdict">{t(lang, `label_${verdict.risk}`)}</h1>
      </header>

      <section className="card reply-card">
        <p className="reply" aria-live="polite">
          {verdict.spoken_reply}
        </p>
      </section>

      {ui.caption && !ui.waitingReply && (
        <section className="card ask-card" data-ask={ui.ask || undefined}>
          <p className="caption question">{ui.caption}</p>
          {asking && <YesNo lang={lang} onAnswer={onAnswer} tapOnly={asking === 'tap'} />}
        </section>
      )}

      {alert?.status === 'sending' && (
        <section className="card alert-card">
          <span className="spinner small" aria-hidden="true" />
        </section>
      )}
      {alert?.status === 'sent' && (
        <section className="card alert-card status ok" aria-live="polite">
          <CheckIcon className="alert-icon" />
          <span>{alert.message}</span>
        </section>
      )}
      {alert?.status === 'demo' && (
        <section className="card alert-card status demo">
          <div className="alert-head">
            <SendIcon className="alert-icon" />
            <span>{alert.message}</span>
          </div>
          <div className="bubble">
            <pre>{alert.text}</pre>
          </div>
          <p className="demo-note">DEMO: not actually sent (no Telegram bot configured)</p>
        </section>
      )}
      {alert?.status === 'failed' && (
        <section className="card alert-card status failed">
          <span>{alert.message}</span>
          {(alert.waLink || alert.smsLink) && (
            <div className="fallback-links">
              {alert.waLink && (
                <a className="link-btn" href={alert.waLink} target="_blank" rel="noreferrer">
                  WhatsApp
                </a>
              )}
              {alert.smsLink && (
                <a className="link-btn" href={alert.smsLink}>
                  SMS
                </a>
              )}
            </div>
          )}
        </section>
      )}

      {ui.waitingReply && (
        <section className="card alert-card waiting" aria-live="polite">
          <HeartIcon className="alert-icon heartbeat" />
          <span>{ui.caption}</span>
        </section>
      )}
      {ui.familyReply?.kind === 'text' && (
        <section className="card alert-card status ok">
          <p className="family-text">
            <b>{ui.familyReply.from}:</b> “{ui.familyReply.text}”
          </p>
        </section>
      )}
      {ui.playingVoice && (
        <section className="card alert-card status ok" aria-live="polite">
          <HeartIcon className="alert-icon heartbeat" />
        </section>
      )}

      {/* Golden hour: a code, PIN or app had already gone to the caller. */}
      {ui.golden && !asking && (
        <section className="card golden-card" role="alert" lang={ui.golden.lang}>
          <h2>{ui.golden.title}</h2>
          <ol>
            {ui.golden.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </section>
      )}

      {/* Awareness: after a scam, the one rule that catches this trick next time. */}
      {verdict.risk === 'scam' && !asking && lessonFor(verdict.scam_type) && (
        <LessonCard lang={lang} lesson={lessonFor(verdict.scam_type)} voiceMode={settings?.voiceMode} />
      )}

      {verdict.risk !== 'safe' && !asking && callHref && (
        <a className="action-btn primary" href={callHref}>
          📞 {t(lang, 'callName', { name: contact || '' })}
        </a>
      )}

      {verdict.risk === 'scam' && !asking && (
        // Real calls to the helpline stay off while the product is being tested.
        <button
          type="button"
          className="helpline-btn"
          disabled={!emergencyCalls}
          onClick={() => emergencyCalls && (window.location.href = 'tel:1930')}
        >
          <PhoneIcon className="alert-icon" />
          <span>
            {t(lang, 'call1930')}
            {!emergencyCalls && <small>demo: does not dial</small>}
          </span>
        </button>
      )}

      {!asking && (
        <button type="button" className={`done-btn ${ui.finished ? 'ready' : ''}`} onClick={onHome}>
          {t(lang, 'home')}
        </button>
      )}

      {/* The logic behind the answer, collapsed: an elder sees only the answer above. */}
      {!asking && ui.finished && traceLines(verdict).length > 0 && (
        <details className="trace">
          <summary>{t(lang, 'howDecided')}</summary>
          <ul dir="ltr" lang="en">
            {traceLines(verdict).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </details>
      )}

      {/* Mentor / tech trace: only on a phone opened once with ?debug=1, never an elder's. */}
      {DEBUG && !asking && <TechTrace verdict={verdict} />}
    </main>
  );
}

function LessonCard({ lang, lesson, voiceMode }) {
  const said = lesson.say[lang] || lesson.say.en;
  const sayLang = lesson.say[lang] ? lang : 'en';
  return (
    <section className="card lesson-card">
      <h2>
        <span aria-hidden="true">{lesson.icon}</span> {t(lang, 'learnTitle')}
      </h2>
      <p lang={sayLang}>{said}</p>
      <button type="button" className="speak-btn" onClick={() => speak(said, sayLang, { mode: voiceMode }).catch(() => {})} aria-label="Read aloud">
        🔊
      </button>
    </section>
  );
}
