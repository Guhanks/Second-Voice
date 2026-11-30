// Inline SVG icons (no icon library, nothing to load).
const base = { viewBox: '0 0 24 24', 'aria-hidden': true };
const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' };

export function MicIcon() {
  return (
    <svg className="icon mic" {...base}>
      <rect x="9" y="2" width="6" height="12" rx="3" fill="currentColor" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v4M8 22h8" {...stroke} />
    </svg>
  );
}

export function SpeakerIcon() {
  return (
    <svg className="icon mic" {...base}>
      <path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" />
      <path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" {...stroke} />
    </svg>
  );
}

export function CloseIcon() {
  return (
    <svg {...base} width="30" height="30">
      <path d="M6 6l12 12M18 6L6 18" {...stroke} strokeWidth="3" />
    </svg>
  );
}

export function ShieldIcon({ className = 'icon' }) {
  return (
    <svg className={className} {...base}>
      <path d="M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z" fill="currentColor" opacity="0.18" />
      <path d="M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z" {...stroke} />
      <path d="M8.5 12l2.5 2.5 4.5-5" {...stroke} />
    </svg>
  );
}

export function StopIcon({ className = 'icon' }) {
  return (
    <svg className={className} {...base}>
      <path d="M8 2h8l6 6v8l-6 6H8l-6-6V8z" fill="currentColor" opacity="0.18" />
      <path d="M8 2h8l6 6v8l-6 6H8l-6-6V8z" {...stroke} />
      <path d="M12 7v6M12 17h.01" {...stroke} strokeWidth="3" />
    </svg>
  );
}

export function AlertIcon({ className = 'icon' }) {
  return (
    <svg className={className} {...base}>
      <path d="M12 3l10 18H2z" fill="currentColor" opacity="0.18" />
      <path d="M12 3l10 18H2z" {...stroke} />
      <path d="M12 10v5M12 18h.01" {...stroke} strokeWidth="3" />
    </svg>
  );
}

export function CheckIcon({ className = 'icon' }) {
  return (
    <svg className={className} {...base}>
      <path d="M5 12.5l4.5 4.5L19 7.5" {...stroke} strokeWidth="3" />
    </svg>
  );
}

export function CrossIcon({ className = 'icon' }) {
  return (
    <svg className={className} {...base}>
      <path d="M6 6l12 12M18 6L6 18" {...stroke} strokeWidth="3" />
    </svg>
  );
}

export function SendIcon({ className = 'icon' }) {
  return (
    <svg className={className} {...base}>
      <path d="M22 2L11 13M22 2l-7 20-4-9-9-4z" {...stroke} />
    </svg>
  );
}

export function HeartIcon({ className = 'icon' }) {
  return (
    <svg className={className} {...base}>
      <path d="M12 21s-8-5.2-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.8-8 11-8 11z" fill="currentColor" />
    </svg>
  );
}
