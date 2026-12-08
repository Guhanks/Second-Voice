// Shared pieces for the Partner console.
import { useCallback, useEffect, useState } from 'react';
import { Icon } from '../family/ui.jsx';

/** Load data, reload when `tick` changes (live events), and expose loading / error states. */
export function useLoad(fn, tick = 0) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(async () => {
    try {
      setData(await fn());
      setError(null);
    } catch (err) {
      setError(err);
    }
  }, [fn]);
  useEffect(() => {
    load();
  }, [load, tick]);
  return { data, error, reload: load };
}

/** Loading and error states for a screen; renders children(data) once loaded. */
export function Loaded({ state, children }) {
  if (state.data) return children(state.data);
  if (state.error)
    return (
      <div className="card-f p-state">
        <Icon name="alert" />
        <p>{state.error.status === 0 ? 'No connection. Retrying when you are back online.' : 'Could not load this page.'}</p>
        <button type="button" className="btn ghost" onClick={state.reload}>
          Try again
        </button>
      </div>
    );
  return (
    <div className="p-state">
      <span className="spin" /> Loading…
    </div>
  );
}

export function Tile({ label, value, sub, tone }) {
  return (
    <div className={`p-tile ${tone || ''}`}>
      <span className="p-tile-label">{label}</span>
      <span className="p-tile-value">{value ?? '–'}</span>
      {sub && <span className="p-tile-sub">{sub}</span>}
    </div>
  );
}

export const fmt = (n) => (n == null ? '–' : Number(n).toLocaleString('en-IN'));

export const STATUS = {
  help: { label: 'Needs help', icon: 'stop', cls: 'scam' },
  missed: { label: 'Missed check-in', icon: 'clock', cls: 'sus' },
  alert: { label: 'Open scam alert', icon: 'alert', cls: 'sus' },
  waiting: { label: 'Not checked in yet', icon: 'clock', cls: 'muted' },
  ok: { label: 'Checked in today', icon: 'check', cls: 'safe' },
  no_phone: { label: 'Phone not connected', icon: 'phone', cls: 'muted' },
};

export function StatusBadge({ status }) {
  const s = STATUS[status] || STATUS.waiting;
  return (
    <span className={`badge ${s.cls}`}>
      <Icon name={s.icon} size={15} /> {s.label}
    </span>
  );
}
