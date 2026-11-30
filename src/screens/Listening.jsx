import YesNo from './YesNo.jsx';
import { MicIcon, CloseIcon, SpeakerIcon } from './icons.jsx';

// Listening: a large pulsing circle so the user knows they are being heard.
// It also hosts the "checking" state and the yes/no fallback questions.
export default function Listening({ lang, ui, asking, onAnswer, onHome }) {
  const checking = ui.mode === 'checking';
  // While the app is talking the mic is closed: show a calm, still circle, not the pulsing one.
  const state = checking ? 'checking' : ui.speaking ? 'speaking' : 'live';
  return (
    <main className="screen listening">
      <button type="button" className="corner-btn" onClick={onHome} aria-label="Back">
        <CloseIcon />
      </button>

      <div className={`orb ${state}`} aria-hidden="true">
        {/* re-keyed on every recognised word so the ring visibly reacts to the voice */}
        {state === 'live' && <span key={ui.heardTick} className="ring" />}
        {state === 'checking' ? <span className="spinner" /> : state === 'speaking' ? <SpeakerIcon /> : <MicIcon />}
      </div>

      <p className="caption" aria-live="polite">
        {ui.caption}
      </p>
      {ui.interim && <p className="interim">“{ui.interim}”</p>}
      {asking && <YesNo lang={lang} onAnswer={onAnswer} />}
    </main>
  );
}
