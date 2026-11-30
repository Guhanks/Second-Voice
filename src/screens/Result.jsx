import { t } from '../lib/i18n.js';
import YesNo from './YesNo.jsx';

// Where the verdict came from (llm / offline / fallback / demo): only with ?debug=1.
const DEBUG = new URLSearchParams(window.location.search).has('debug');

// Result: verdict in one word, the spoken reply in very large text,
// then the consent question and alert status.
export default function Result({ lang, ui, verdict, alert, asking, onAnswer, onHome }) {
  if (!verdict) return null;
  return (
    <main className={`screen result risk-${verdict.risk}`}>
      <h1 className="verdict">{t(lang, `label_${verdict.risk}`)}</h1>
      <p className="reply" aria-live="assertive">
        {verdict.spoken_reply}
      </p>

      {ui.caption && <p className="caption question">{ui.caption}</p>}
      {asking && <YesNo lang={lang} onAnswer={onAnswer} />}

      {alert?.status === 'sending' && <p className="status">…</p>}
      {alert?.status === 'sent' && <p className="status ok">✓</p>}
      {alert?.status === 'demo' && (
        <details className="status demo" open>
          <summary>DEMO: alert not actually sent (no Telegram bot configured). This is the message:</summary>
          <pre>{alert.text}</pre>
        </details>
      )}
      {alert?.status === 'failed' && (alert.waLink || alert.smsLink) && (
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

      {!asking && (
        <button type="button" className={`done-btn ${ui.finished ? 'ready' : ''}`} onClick={onHome}>
          {t(lang, 'home')}
        </button>
      )}

      {ui.playingVoice && (
        <p className="status ok" aria-live="polite">
          🔊 ♥
        </p>
      )}

      {DEBUG && verdict.source && <p className="source">source: {verdict.source}</p>}
    </main>
  );
}
