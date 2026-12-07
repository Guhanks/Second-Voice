import { useMemo, useState } from 'react';
import { loadHistory, summarise, SCAM_TYPE_LABEL } from '../lib/history.js';
import { AlertIcon, ShieldIcon, StopIcon } from './icons.jsx';

const VERDICT = {
  scam: { Icon: StopIcon, label: 'Scam' },
  suspicious: { Icon: AlertIcon, label: 'Suspicious' },
  safe: { Icon: ShieldIcon, label: 'Looks safe' },
};

const when = (ms) =>
  new Date(ms).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

// History tab: the family's view of every check made on this device.
// Only verdicts and one-line summaries are kept, never what the elder said.
export default function History() {
  const [list] = useState(loadHistory);
  const [filter, setFilter] = useState('all');
  const stats = useMemo(() => summarise(list), [list]);
  const shown = filter === 'all' ? list : list.filter((e) => e.risk === filter);
  const maxType = stats.byType[0]?.[1] || 1;

  return (
    <main className="page history">
      <h1>History</h1>
      <p className="muted">Every check made on this phone. What was said is never stored, only the verdict.</p>

      <div className="stat-tiles">
        <Tile value={stats.total} label="Checks" />
        <Tile value={stats.scams} label="Scams caught" tone="scam" />
        <Tile value={stats.alerted} label="Family alerted" />
        <Tile value={stats.month} label="Last 30 days" />
      </div>

      {list.length === 0 ? (
        <section className="empty">
          <ShieldIcon className="empty-icon" />
          <h2>No checks yet</h2>
          <p className="muted">
            When the big button is used, each verdict appears here. To see an example, go to Check and hold the big button
            for 2 seconds (demo mode).
          </p>
        </section>
      ) : (
        <>
          {stats.byType.length > 0 && (
            <section>
              <h2>What kind of calls</h2>
              <p className="muted small">Scam and suspicious calls by type</p>
              <ul className="hbars" aria-label="Scam and suspicious calls by type">
                {stats.byType.map(([type, n]) => (
                  <li key={type} title={`${SCAM_TYPE_LABEL[type] || type}: ${n} call${n === 1 ? '' : 's'}`}>
                    <span className="hbar-label">{SCAM_TYPE_LABEL[type] || type}</span>
                    <span className="hbar-track">
                      <span className="hbar-fill" style={{ width: `${(n / maxType) * 100}%` }} />
                    </span>
                    <span className="hbar-value">{n}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section>
            <div className="list-head">
              <h2>All checks</h2>
              <div className="chips" role="group" aria-label="Filter">
                {['all', 'scam', 'suspicious', 'safe'].map((f) => (
                  <button
                    key={f}
                    type="button"
                    className={`chip ${filter === f ? 'on' : ''}`}
                    aria-pressed={filter === f}
                    onClick={() => setFilter(f)}
                  >
                    {f === 'all' ? 'All' : VERDICT[f].label}
                  </button>
                ))}
              </div>
            </div>
            <ol className="checks">
              {shown.map((e) => {
                const v = VERDICT[e.risk] || VERDICT.suspicious;
                return (
                  <li key={e.id} className={`check risk-${e.risk}`}>
                    <div className="check-top">
                      <span className={`pill risk-${e.risk}`}>
                        <v.Icon className="icon" /> {v.label}
                      </span>
                      <span className="muted small">{when(e.at)}</span>
                    </div>
                    {e.risk !== 'safe' && e.scamType && e.scamType !== 'none' && (
                      <div className="check-type">{SCAM_TYPE_LABEL[e.scamType] || e.scamType}</div>
                    )}
                    {e.summary && <p className="check-summary">{e.summary}</p>}
                    <div className="tags">
                      {e.alerted && <span className="tag ok">✓ Family alerted</span>}
                      {e.demo && <span className="tag">Demo</span>}
                      {e.source === 'offline' && <span className="tag">Offline check</span>}
                    </div>
                  </li>
                );
              })}
              {shown.length === 0 && <li className="muted small">Nothing in this filter.</li>}
            </ol>
          </section>
        </>
      )}
    </main>
  );
}

function Tile({ value, label, tone }) {
  return (
    <div className={`stat-tile ${tone ? `tone-${tone}` : ''}`}>
      <span className="stat-tile-value">{value}</span>
      <span className="stat-tile-label">{label}</span>
    </div>
  );
}
