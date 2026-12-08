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

export function GearIcon({ className = 'icon' }) {
  return (
    <svg className={className} {...base}>
      <circle cx="12" cy="12" r="3" {...stroke} />
      <path
        d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"
        {...stroke}
      />
    </svg>
  );
}

export function ClockIcon({ className = 'icon' }) {
  return (
    <svg className={className} {...base}>
      <circle cx="12" cy="12" r="9" {...stroke} />
      <path d="M12 7v5l3 2" {...stroke} />
    </svg>
  );
}

// (BookIcon is defined once, further down: used by the Guide tab and Story time.)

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

export function PhoneIcon({ className = 'icon' }) {
  return (
    <svg className={className} {...base}>
      <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.8 2z" fill="currentColor" />
    </svg>
  );
}

export function BookIcon({ className = 'icon' }) {
  return (
    <svg className={className} {...base}>
      <path d="M2 4h7a3 3 0 0 1 3 3v14a2 2 0 0 0-2-2H2zM22 4h-7a3 3 0 0 0-3 3v14a2 2 0 0 1 2-2h8z" fill="currentColor" opacity="0.2" />
      <path d="M2 4h7a3 3 0 0 1 3 3v14a2 2 0 0 0-2-2H2zM22 4h-7a3 3 0 0 0-3 3v14a2 2 0 0 1 2-2h8z" {...stroke} />
    </svg>
  );
}

export function PlayIcon({ className = 'icon' }) {
  return (
    <svg className={className} {...base}>
      <path d="M7 4l13 8-13 8z" fill="currentColor" />
    </svg>
  );
}

export function PauseIcon({ className = 'icon' }) {
  return (
    <svg className={className} {...base}>
      <rect x="6" y="4" width="4" height="16" rx="1" fill="currentColor" />
      <rect x="14" y="4" width="4" height="16" rx="1" fill="currentColor" />
    </svg>
  );
}

export function NextIcon({ className = 'icon' }) {
  return (
    <svg className={className} {...base}>
      <path d="M5 4l10 8-10 8z" fill="currentColor" />
      <rect x="17" y="4" width="3" height="16" rx="1" fill="currentColor" />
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

/** A phone handset with sound waves: "listen to my call". */
export function CallGuardIcon({ className = 'icon' }) {
  return (
    <svg className={className} {...base}>
      <path d="M17 15.6v2.4a1.6 1.6 0 0 1-1.8 1.6 15.8 15.8 0 0 1-6.9-2.5 15.6 15.6 0 0 1-4.8-4.8A15.8 15.8 0 0 1 1 5.4 1.6 1.6 0 0 1 2.6 3.6H5a1.6 1.6 0 0 1 1.6 1.4c.1.8.3 1.5.6 2.2a1.6 1.6 0 0 1-.4 1.7l-1 1a12.8 12.8 0 0 0 4.8 4.8l1-1a1.6 1.6 0 0 1 1.7-.4c.7.3 1.4.5 2.2.6a1.6 1.6 0 0 1 1.5 1.7z" fill="currentColor" />
      <path d="M15 2.5a6.5 6.5 0 0 1 6.5 6.5M15 6a3 3 0 0 1 3 3" {...stroke} />
    </svg>
  );
}
