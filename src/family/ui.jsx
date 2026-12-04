// Shared pieces for the Family app.
import { useEffect } from 'react';

const P = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' };
const paths = {
  home: <path d="M3 11l9-8 9 8M5 10v10h14V10" {...P} />,
  bell: <path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0" {...P} />,
  book: <path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 21V5M8 7h7" {...P} />,
  gear: (
    <>
      <circle cx="12" cy="12" r="3" {...P} />
      <path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-2.7-1.1l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0-1.1-2.7H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.1-2.7l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 2.7-1.1V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 2.7 1.1l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0 1.1 2.7H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z" {...P} />
    </>
  ),
  phone: <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.8 2z" {...P} />,
  shield: <path d="M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5zM8.5 12l2.5 2.5 4.5-5" {...P} />,
  alert: <path d="M12 3l10 18H2zM12 10v5M12 18h.01" {...P} />,
  stop: <path d="M8 2h8l6 6v8l-6 6H8l-6-6V8zM12 7v6M12 17h.01" {...P} />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" {...P} />,
  heart: <path d="M12 21s-8-5.2-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.8-8 11-8 11z" {...P} />,
  mic: <path d="M12 2a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V5a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v4" {...P} />,
  send: <path d="M22 2L11 13M22 2l-7 20-4-9-9-4z" {...P} />,
  users: <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8" {...P} />,
  qr: <path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM18 18h3v3h-3zM14 18h2M18 14h3" {...P} />,
  file: <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h5" {...P} />,
  back: <path d="M15 18l-6-6 6-6" {...P} />,
  copy: <path d="M9 9h11v11H9zM5 15H4V4h11v1" {...P} />,
  share: <path d="M4 12v8h16v-8M16 6l-4-4-4 4M12 2v14" {...P} />,
  clock: <path d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2" {...P} />,
  play: <path d="M7 4l13 8-13 8z" {...P} />,
  stopSq: <rect x="6" y="6" width="12" height="12" rx="2" {...P} />,
  trash: <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" {...P} />,
  x: <path d="M6 6l12 12M18 6L6 18" {...P} />,
};

export function Icon({ name, size = 22, className = '' }) {
  return (
    <svg className={`ficon ${className}`} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      {paths[name]}
    </svg>
  );
}

export const RISK = {
  scam: { label: 'Scam', icon: 'stop', cls: 'scam' },
  suspicious: { label: 'Be careful', icon: 'alert', cls: 'sus' },
  safe: { label: 'Looked safe', icon: 'shield', cls: 'safe' },
};

export const MOOD = {
  well: { label: 'Feeling well', emoji: '💚', cls: 'safe' },
  okay: { label: 'Managing', emoji: '💛', cls: 'sus' },
  unwell: { label: 'Not well', emoji: '🆘', cls: 'scam' },
  unclear: { label: 'Checked in', emoji: '🤍', cls: 'muted' },
};

export function RiskBadge({ risk }) {
  const r = RISK[risk] || RISK.suspicious;
  return (
    <span className={`badge ${r.cls}`}>
      <Icon name={r.icon} size={16} /> {r.label}
    </span>
  );
}

export function timeAgo(t) {
  if (!t) return 'never';
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}

export const clock = (t) =>
  new Date(t).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export function Sheet({ title, onClose, children }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="sheet-backdrop" onClick={onClose} role="presentation">
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Empty({ icon, title, children }) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <Icon name={icon} size={30} />
      </div>
      <p className="empty-title">{title}</p>
      {children && <p className="muted">{children}</p>}
    </div>
  );
}
