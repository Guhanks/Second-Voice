// Second Voice for Partners: banks, insurers, care homes, NGOs and resident
// associations that protect many elders. The paying side of the product.
// Routes: /partner (overview), /partner/radar, /partner/roster, /partner/enroll, /partner/report
import { useCallback, useEffect, useState } from 'react';
import '../family/family.css';
import './partner.css';
import { ORG_KINDS, partnerApi, partnerSignOut, partnerToken, setPartnerToken } from '../lib/partnerApi.js';
import { SCAM_TYPE_LABEL } from '../lib/history.js';
import { Icon } from '../family/ui.jsx';
import { useLoad } from './common.jsx';
import Onboarding from './Onboarding.jsx';
import Overview from './Overview.jsx';
import Radar from './Radar.jsx';
import Roster from './Roster.jsx';
import Enroll from './Enroll.jsx';
import Report from './Report.jsx';

const NAV = [
  ['/partner', 'home', 'Overview'],
  ['/partner/radar', 'alert', 'Scam Radar'],
  ['/partner/roster', 'users', 'Elders'],
  ['/partner/enroll', 'qr', 'Enroll families'],
  ['/partner/report', 'file', 'Impact report'],
];

export default function PartnerApp() {
  const [path, setPath] = useState(window.location.pathname);
  const [token, setToken] = useState(partnerToken());
  const [tick, setTick] = useState(0); // bumps on every live event: screens reload
  const [flash, setFlash] = useState(null); // the latest live event, shown briefly

  const nav = useCallback((to) => {
    window.history.pushState(null, '', to);
    setPath(new URL(to, window.location.origin).pathname);
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    document.title = 'Second Voice for Partners';
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Live: a check, alert or check-in anywhere among this partner's elders.
  useEffect(() => {
    if (!token) return undefined;
    const bump = (kind) => (data) => {
      setTick((n) => n + 1);
      setFlash({ kind, ...data, id: Date.now() });
    };
    const reload = () => setTick((n) => n + 1);
    const stop = partnerApi.live({
      hello: reload, // (re)connected: catch up on anything missed while the connection was down
      check: bump('check'),
      atRisk: bump('atRisk'),
      alert: bump('alert'),
      checkin: bump('checkin'),
      missed: bump('missed'),
      number: bump('number'),
      warning: bump('warning'),
    });
    const poll = setInterval(reload, 60000); // safety net; also moves the "x min ago" labels
    return () => {
      stop();
      clearInterval(poll);
    };
  }, [token]);

  useEffect(() => {
    if (!flash) return undefined;
    const t = setTimeout(() => setFlash(null), 6000);
    return () => clearTimeout(t);
  }, [flash]);

  const overviewFn = useCallback(() => partnerApi.overview(), []);
  const ov = useLoad(token ? overviewFn : nullFn, tick);
  const org = ov.data?.org;
  useEffect(() => {
    if (ov.error?.status === 401) signOut();
  }, [ov.error]);

  function signOut() {
    partnerSignOut();
    setToken(null);
    nav('/partner');
  }

  if (!token)
    return (
      <div className="fam partner">
        <Onboarding
          onSignedIn={(t) => {
            setPartnerToken(t);
            setToken(t);
            nav('/partner');
          }}
        />
      </div>
    );

  let screen;
  if (path.startsWith('/partner/radar')) screen = <Radar tick={tick} org={org} />;
  else if (path.startsWith('/partner/roster')) screen = <Roster tick={tick} />;
  else if (path.startsWith('/partner/enroll')) screen = <Enroll org={org} />;
  else if (path.startsWith('/partner/report')) screen = <Report tick={tick} />;
  else screen = <Overview state={ov} flash={flash} nav={nav} />;

  return (
    <div className="fam partner">
      <aside className="p-side">
        <span className="f-brand">
          <Icon name="shield" /> Second Voice
        </span>
        <span className="p-side-sub">for Partners</span>
        {org && (
          <div className="p-org">
            <b>{org.name}</b>
            <span>{ORG_KINDS[org.kind]}</span>
            <span className="p-plan">{org.demo ? 'Demo data' : 'Pilot · free for 90 days'}</span>
          </div>
        )}
        <nav aria-label="Partner console">
          {NAV.map(([to, icon, label]) => {
            const on = to === '/partner' ? path === '/partner' || path === '/partner/' : path.startsWith(to);
            return (
              <button key={to} type="button" className={on ? 'on' : ''} aria-current={on ? 'page' : undefined} onClick={() => nav(to)}>
                <Icon name={icon} size={20} /> {label}
              </button>
            );
          })}
        </nav>
        <span className="grow" />
        <p className="p-side-note">You see counts and scam types only, never what was said or who the family is.</p>
        <button
          type="button"
          className="p-link"
          onClick={() =>
            (org?.demo ||
              window.confirm('Sign out of this partner console? There is no password: this browser is the only way in.')) &&
            signOut()
          }
        >
          {org?.demo ? 'Leave the demo' : 'Sign out'}
        </button>
      </aside>
      <main className="p-main">
        {flash && <LiveToast flash={flash} />}
        {screen}
      </main>
    </div>
  );
}

const nullFn = async () => null;

function LiveToast({ flash }) {
  const text =
    flash.kind === 'check'
      ? flash.risk === 'safe'
        ? 'An elder checked a call: it looked safe.'
        : flash.helpline
          ? `A call to the phone helpline: ${flash.risk === 'scam' ? 'scam' : 'be careful'}, ${SCAM_TYPE_LABEL[flash.scamType] || 'other'}.`
        : flash.live && flash.risk === 'scam'
          ? `Call Guard stopped a scam during the call: ${SCAM_TYPE_LABEL[flash.scamType] || 'other'}.`
          : `An elder checked a call: ${flash.risk === 'scam' ? 'scam' : 'be careful'}, ${SCAM_TYPE_LABEL[flash.scamType] || 'other'}.`
      : flash.kind === 'atRisk'
        ? `Money at risk: an elder said a code or app had already gone to a caller (${SCAM_TYPE_LABEL[flash.scamType] || 'other'}). Steps to stop the money were spoken at once.`
      : flash.kind === 'warning'
        ? `Warning sent: ${flash.elders} ${flash.elders === 1 ? 'elder' : 'elders'} will hear about ${SCAM_TYPE_LABEL[flash.scamType] || 'this scam'} calls in their own language.`
      : flash.kind === 'number'
        ? `A family flagged a scam number (${flash.masked}): reported by ${flash.families} ${flash.families === 1 ? 'family' : 'families'} now.`
        : flash.kind === 'alert'
        ? 'A family was alerted, with the elder’s permission.'
        : flash.kind === 'checkin'
          ? flash.needsHelp
            ? 'An elder said they are not well. Their family has been told.'
            : 'An elder checked in.'
          : 'An elder missed their check-in. Their family has been told.';
  return (
    <div className={`p-live ${flash.risk === 'scam' || flash.needsHelp || flash.kind === 'number' || flash.kind === 'atRisk' ? 'scam' : ''}`} role="status">
      <span className="p-dot" /> Live · {text}
    </div>
  );
}
