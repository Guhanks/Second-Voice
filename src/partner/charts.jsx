// Small SVG charts for the Partner console, no chart library.
// Colour by job: risk colours (safe / be careful / scam, validated for colour-blind
// separation, stacked so red and green never touch) and one navy hue for trends.
// Every chart has a legend or a title naming it, a hover tooltip, and a table view.
import { useState } from 'react';

export const RISK_COLOR = { safe: '#187a43', suspicious: '#d08a00', scam: '#c8102e' };
export const RISK_LABEL = { safe: 'Looked safe', suspicious: 'Be careful', scam: 'Scam' };
const INK = '#7c2d12'; // terracotta (primary)
const SOFT = '#d6c3b6'; // de-emphasised earlier weeks
const GRID = '#ebe0d4';

const dayLabel = (t) => new Date(t).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });

/** A bar with a 4px rounded data end and a square base. */
function barPath(x, y, w, h, r = 4) {
  if (h <= 0) return '';
  const rr = Math.min(r, h, w / 2);
  return `M${x},${y + h} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${y + h} Z`;
}

function niceMax(v) {
  if (v <= 4) return 4;
  if (v < 10) return Math.ceil(v / 2) * 2; // even, so the middle tick is a whole number of calls
  const step = Math.pow(10, Math.floor(Math.log10(v)));
  return Math.ceil(v / step) * step;
}

export function Legend({ items }) {
  return (
    <div className="p-legend">
      {items.map(([key, label]) => (
        <span key={key}>
          <i style={{ background: RISK_COLOR[key] || INK }} /> {label}
        </span>
      ))}
    </div>
  );
}

/** Calls checked per day for 30 days, stacked: looked safe, be careful, scam (top). */
export function TrendChart({ days }) {
  const [hover, setHover] = useState(null);
  const [table, setTable] = useState(false);
  const W = 720;
  const H = 200;
  const pad = { l: 34, r: 8, t: 10, b: 26 };
  const max = niceMax(Math.max(1, ...days.map((d) => d.checks)));
  const slot = (W - pad.l - pad.r) / days.length;
  const bw = Math.min(14, slot - 4);
  const y = (v) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
  const ticks = [0, max / 2, max];

  if (table)
    return (
      <div className="p-chart">
        <ChartHead table={table} setTable={setTable} />
        <div className="p-table-wrap">
          <table className="p-table">
            <thead>
              <tr>
                <th>Day</th>
                <th>Checked</th>
                <th>Scam</th>
                <th>Be careful</th>
                <th>Looked safe</th>
              </tr>
            </thead>
            <tbody>
              {[...days].reverse().map((d) => (
                <tr key={d.day}>
                  <td>{dayLabel(d.day)}</td>
                  <td>{d.checks}</td>
                  <td>{d.scams}</td>
                  <td>{d.suspicious}</td>
                  <td>{d.checks - d.scams - d.suspicious}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );

  return (
    <div className="p-chart">
      <ChartHead table={table} setTable={setTable} />
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Calls checked per day for the last 30 days, by verdict">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth="1" />
            <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" className="p-axis">
              {t}
            </text>
          </g>
        ))}
        {days.map((d, i) => {
          const x = pad.l + i * slot + (slot - bw) / 2;
          const safe = d.checks - d.scams - d.suspicious;
          // bottom to top: safe, suspicious, scam, with a 2px surface gap between segments
          const segs = [
            ['safe', safe],
            ['suspicious', d.suspicious],
            ['scam', d.scams],
          ].filter(([, v]) => v > 0);
          let base = y(0);
          return (
            <g key={d.day} onMouseEnter={() => setHover({ i, d })} onMouseLeave={() => setHover(null)}>
              <rect x={pad.l + i * slot} y={pad.t} width={slot} height={H - pad.t - pad.b} fill="transparent" />
              {segs.map(([k, v], j) => {
                const px = y(0) - y(v); // this segment's height
                const top = base - px;
                const h = Math.max(0, px - (j > 0 ? 2 : 0)); // 2px surface gap below every segment but the first
                const el = (
                  <path
                    key={k}
                    d={j === segs.length - 1 ? barPath(x, top, bw, h) : `M${x},${top} h${bw} v${h} h${-bw} Z`}
                    fill={RISK_COLOR[k]}
                    opacity={hover && hover.i !== i ? 0.45 : 1}
                  />
                );
                base = top;
                return el;
              })}
              {(i % 7 === 2 || i === days.length - 1) && (
                <text x={x + bw / 2} y={H - 8} textAnchor="middle" className="p-axis">
                  {i === days.length - 1 ? 'Today' : dayLabel(d.day)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {hover && (
        <div className="p-tip" style={{ left: `${((pad.l + hover.i * slot + slot / 2) / W) * 100}%` }}>
          <b>{dayLabel(hover.d.day)}</b>
          <span>{hover.d.checks} checked</span>
          <span>
            <i style={{ background: RISK_COLOR.scam }} /> {hover.d.scams} scam
          </span>
          <span>
            <i style={{ background: RISK_COLOR.suspicious }} /> {hover.d.suspicious} be careful
          </span>
        </div>
      )}
      <Legend items={[['scam', 'Scam'], ['suspicious', 'Be careful'], ['safe', 'Looked safe']]} />
    </div>
  );
}

function ChartHead({ table, setTable }) {
  return (
    <div className="p-chart-tools">
      <button type="button" className="p-link" onClick={() => setTable(!table)}>
        {table ? 'Show chart' : 'Show as table'}
      </button>
    </div>
  );
}

/** Four weekly bars for one scam type: earlier weeks soft, this week in ink.
 *  `max` is shared by every row of the table, so rows can be compared honestly. */
export function WeekBars({ weekly, weekStarts, label, max: sharedMax }) {
  const W = 120;
  const H = 40;
  const max = Math.max(1, sharedMax || 0, ...weekly);
  const slot = W / weekly.length;
  const bw = Math.min(18, slot - 6);
  return (
    <svg className="p-weeks" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}: ${weekly.join(', ')} per week, oldest first`}>
      <line x1="0" x2={W} y1={H - 0.5} y2={H - 0.5} stroke={GRID} />
      {weekly.map((v, i) => {
        const h = Math.max(v ? 3 : 0, ((H - 4) * v) / max);
        return (
          <path key={i} d={barPath(i * slot + (slot - bw) / 2, H - h, bw, h)} fill={i === weekly.length - 1 ? INK : SOFT}>
            <title>{`Week of ${dayLabel(weekStarts[i])}: ${v}`}</title>
          </path>
        );
      })}
    </svg>
  );
}

/** A horizontal bar with its value at the tip. */
export function HBar({ value, max, title }) {
  const pct = max ? Math.max(value ? 2 : 0, (value / max) * 100) : 0;
  return (
    <div className="p-hbar" title={title}>
      <span style={{ width: `${pct}%` }} />
      <b>{value}</b>
    </div>
  );
}
