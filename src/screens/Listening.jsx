import { t } from '../lib/i18n.js';
import YesNo from './YesNo.jsx';
import { MicIcon, CloseIcon, SpeakerIcon } from './icons.jsx';

// Listening: a large pulsing circle so the user knows they are being heard.
// It also hosts the "checking" state and the yes/no fallback questions.
export default function Listening({ lang, ui, asking, onAnswer, onHome, choices, onChoice, onDone }) {
  const checking = ui.mode === 'checking';
  // While the app is talking the mic is closed: show a calm speaker, not the pulsing mic.
  const state = checking ? 'checking' : ui.speaking ? 'speaking' : 'live';
  return (
    <main className={`screen listening state-${state}`}>
      <button type="button" className="corner-btn" onClick={onHome} aria-label="Back">
        <CloseIcon />
      </button>

      <div className="orb-wrap">
        {state === 'live' && (
          <>
            <span className="orb-ring r1" aria-hidden="true" />
            <span className="orb-ring r2" aria-hidden="true" />
          </>
        )}
        <div className={`orb ${state}`} aria-hidden="true">
          {/* re-keyed on every recognised word so the ring visibly reacts to the voice */}
          {state === 'live' && <span key={ui.heardTick} className="ring" />}
          {state === 'checking' ? <span className="spinner" /> : state === 'speaking' ? <SpeakerIcon /> : <MicIcon />}
        </div>
      </div>

      {state === 'live' && (
        <div className="bars" aria-hidden="true" key={`b${ui.heardTick}`}>
          {[0, 1, 2, 3, 4].map((i) => (
            <span key={i} style={{ animationDelay: `${i * 0.08}s` }} />
          ))}
        </div>
      )}

      <p className="caption" aria-live="polite">
        {ui.caption}
      </p>
      {ui.interim && (
        <div className="said-card">
          <p className="interim">“{ui.interim}”</p>
        </div>
      )}
      {/* A loud room may never go quiet: "I'm done" sends what was said straight away. */}
      {ui.canFinish && state === 'live' && (
        <button type="button" className="done-speaking" onClick={onDone}>
          {t(lang, 'doneSpeaking')}
        </button>
      )}
      {asking && <YesNo lang={lang} onAnswer={onAnswer} tapOnly={asking === 'tap'} />}
      {choices && (
        <div className="choices">
          {choices.map((c) => (
            <button key={c.key} type="button" className={`choice ${c.key}`} onClick={() => onChoice(c.key)}>
              <span aria-hidden="true">{c.emoji}</span> {c.label}
            </button>
          ))}
        </div>
      )}
    </main>
  );
}
