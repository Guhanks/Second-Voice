import { BookIcon, ClockIcon, GearIcon, ShieldIcon } from './icons.jsx';

const TABS = [
  { route: 'app', href: '#', label: 'Check', Icon: ShieldIcon },
  { route: 'history', href: '#history', label: 'History', Icon: ClockIcon },
  { route: 'guide', href: '#guide', label: 'Guide', Icon: BookIcon },
  { route: 'setup', href: '#setup', label: 'Settings', Icon: GearIcon },
];

// Bottom navigation. Hidden while a check is running, so the elder only ever
// sees the conversation on screen.
export default function TabBar({ route }) {
  return (
    <nav className="tabbar" aria-label="Main">
      {TABS.map(({ route: r, href, label, Icon }) => (
        <a key={r} href={href} className={`tab ${route === r ? 'on' : ''}`} aria-current={route === r ? 'page' : undefined}>
          <Icon className="tab-icon" />
          <span>{label}</span>
        </a>
      ))}
    </nav>
  );
}
