import { useRef } from 'react';
import { t } from '../lib/i18n.js';
import { MicIcon, ShieldIcon } from './icons.jsx';

const LONG_PRESS_MS = 1500;

// Home: one big button. A hidden long-press loads demo mode.
export default function Home({ lang, onTap, onLongPress }) {
  const timer = useRef(null);
  const longFired = useRef(false);

  const down = () => {
    longFired.current = false;
    timer.current = setTimeout(() => {
      longFired.current = true;
      onLongPress();
    }, LONG_PRESS_MS);
  };
  const cancel = () => clearTimeout(timer.current);
  const click = () => {
    cancel();
    if (!longFired.current) onTap();
  };

  return (
    <main className="screen home">
      <div className="brand" aria-hidden="true">
        <ShieldIcon className="brand-icon" />
        Second Voice
      </div>

      <div className="big-btn-wrap">
        <span className="halo halo-1" aria-hidden="true" />
        <span className="halo halo-2" aria-hidden="true" />
        <button
          type="button"
          className="big-btn"
          onPointerDown={down}
          onPointerUp={cancel}
          onPointerLeave={cancel}
          onPointerCancel={cancel}
          onClick={click}
          onContextMenu={(e) => e.preventDefault()}
          aria-label={t(lang, 'tap')}
        >
          <MicIcon />
          <span className="big-btn-label">{t(lang, 'tap')}</span>
        </button>
      </div>
    </main>
  );
}
