import { t } from '../lib/i18n.js';
import YesNo from './YesNo.jsx';
import { AlertIcon, CheckIcon, HeartIcon, PhoneIcon, SendIcon, ShieldIcon, StopIcon } from './icons.jsx';

// Where the verdict came from (llm / offline / fallback / demo): only with ?debug=1.
const DEBUG = new URLSearchParams(window.location.search).has('debug');

const VERDICT_ICON = { scam: StopIcon, suspicious: AlertIcon, safe: ShieldIcon };

// Result: verdict in one word, the spoken reply in very large text,
// then the consent question and alert status.
export default function Result({ lang, ui, verdict, alert, asking, onAnswer, onHome, emergencyCalls = false }) {
  if (!verdict) return null;
  const Icon = VERDICT_ICON[verdict.risk] || AlertIcon;
  return (
    <main className={`screen result risk-${verdict.risk}`}>
      <header className="verdict-band">
        <Icon className="verdict-icon" />
        <h1 className="verdict">{t(lang, `label_${verdict.risk}`)}</h1>
      </header>

      <section className="card reply-card">
        <p className="reply" aria-live="assertive">
          {verdict.spoken_reply}
        </p>
      </section>

      {ui.caption && (
        <section className="card ask-card">
          <p className="caption question">{ui.caption}</p>
          {asking && <YesNo lang={lang} onAnswer={onAnswer} />}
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

      {ui.playingVoice && (
        <section className="card alert-card status ok" aria-live="polite">
          <HeartIcon className="alert-icon heartbeat" />
        </section>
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
            {!emergencyCalls && <small>disabled during testing</small>}
          </span>
        </button>
      )}

      {!asking && (
        <button type="button" className={`done-btn ${ui.finished ? 'ready' : ''}`} onClick={onHome}>
          {t(lang, 'home')}
        </button>
      )}

      {DEBUG && verdict.source && <p className="source">source: {verdict.source}</p>}
    </main>
  );
}
