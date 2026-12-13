import { t } from '../lib/i18n.js';
import { CallGuardIcon, CloseIcon, StopIcon, SpeakerIcon, AlertIcon, ShieldIcon } from './icons.jsx';

const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

// Call Guard screen. While listening: a visible "listening" state with a timer,
// what it has understood so far, the privacy promise and a big Stop button.
// On a scam: the whole screen turns red with one instruction, END THE CALL.
export default function CallGuard({ lang, ui, onStop, onHome }) {
  const g = ui.guard || { phase: 'starting', elapsed: 0 };
  const scam = g.phase === 'scam';
  const ended = ['nomic', 'blocked', 'nothing', 'safe', 'careful'].includes(g.phase);
  const status =
    g.risk === 'suspicious'
      ? { cls: 'careful', Icon: AlertIcon, text: t(lang, 'guardSoFarCareful') }
      : { cls: 'calm', Icon: ShieldIcon, text: t(lang, 'guardSoFar') };

  if (scam) {
    return (
      <main className="screen guard guard-scam" role="alert">
        {/* Always a way out: stops the speaking at once (e.g. if it was a mistake). */}
        <button type="button" className="corner-btn" onClick={onHome} aria-label="Back">
          <CloseIcon />
        </button>
        <StopIcon className="guard-stop-icon" />
        <h1 className="guard-scam-label">{t(lang, 'label_scam')}</h1>
        <p className="guard-end">{t(lang, 'guardEndCall')}</p>
        {g.speakingTo && (
          <p className="guard-speaking" aria-live="polite">
            <SpeakerIcon /> {t(lang, g.speakingTo === 'caller' ? 'guardTellingCaller' : 'guardTellingYou')}
          </p>
        )}
        {g.claims && <p className="guard-claims">Caller says: {g.claims}{g.wants ? ` · wants: ${g.wants}` : ''}</p>}
      </main>
    );
  }

  return (
    <main className={`screen guard phase-${g.phase}`}>
      <button type="button" className="corner-btn" onClick={onHome} aria-label="Back">
        <CloseIcon />
      </button>

      {/* No aria-live: a timer read out every second would talk over the app. */}
      <div className="guard-pill">
        {g.phase === 'listening' ? (
          <>
            <span className="rec-dot" aria-hidden="true" /> {t(lang, 'guardOn')} · {mmss(g.elapsed || 0)}
          </>
        ) : (
          t(lang, 'guardTile')
        )}
      </div>

      <div className="guard-visual" aria-hidden="true">
        {g.phase === 'listening' && (
          <>
            <span className="guard-wave w1" />
            <span className="guard-wave w2" />
            <span className="guard-wave w3" />
          </>
        )}
        <div className="guard-core">
          <CallGuardIcon className="guard-icon" />
        </div>
      </div>

      {!ended && (
        <>
          <h1 className="guard-title">{t(lang, 'guardTitle')}</h1>
          <p className="guard-hint">
            {g.protectedCall ? '📞 On a protected call. Second Voice is listening from the first second.' : t(lang, 'guardSpeaker')}
          </p>
          {g.phase === 'listening' && (
            <div className={`guard-status ${status.cls}`}>
              <status.Icon className="icon" />
              <span>{status.text}</span>
              {g.busy && <span className="spinner small" aria-label="checking" />}
            </div>
          )}
          {g.claims && <p className="guard-claims">Caller says: {g.claims}</p>}
          {g.phase === 'listening' && (
            <p className="guard-pieces" aria-live="off">
              🔒 {g.busy ? `Checking ${g.pieceSec}-second piece ${g.piece} of ${g.maxPieces}` : `${g.checks} of ${g.maxPieces} ${g.pieceSec}-second pieces checked`} · nothing stored
            </p>
          )}
          <p className="guard-private">🔒 {t(lang, 'guardPrivate')}</p>
          <button type="button" className="guard-stop" onClick={onStop}>
            {g.protectedCall ? '📵 Hang up' : t(lang, 'guardStop')}
          </button>
        </>
      )}

      {ended && (
        <>
          <p className="caption">{ui.caption}</p>
          <button type="button" className={`done-btn ${ui.finished ? 'ready' : ''}`} onClick={onHome}>
            {t(lang, 'home')}
          </button>
        </>
      )}
    </main>
  );
}
