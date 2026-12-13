// Second Voice Family: the adult child's side of the product.
// Routes: /family (home), /family/alerts, /family/alert/:id, /family/library,
// /family/settings, /family/connect, /family/join?code=…
import { useCallback, useEffect, useState } from 'react';
import './family.css';
import { familyApi, familyToken, setFamilyToken, signOut, signOutFully } from '../lib/familyApi.js';
import { registerSW, setManifest } from '../lib/pwa.js';
import { Icon, RISK } from './ui.jsx';
import { SCAM_TYPE_LABEL } from '../lib/history.js';
import Onboarding from './Onboarding.jsx';
import Join from './Join.jsx';
import Home from './Home.jsx';
import { AlertDetail, AlertsList } from './Alerts.jsx';
import Settings from './Settings.jsx';
import Library from './Library.jsx';
import Connect from './Connect.jsx';
import { ReportNumber, findNumber } from './Numbers.jsx';

const TABS = [
  ['/family', 'home', 'Home'],
  ['/family/alerts', 'bell', 'Alerts'],
  ['/family/library', 'book', 'Scam guide'],
  ['/family/settings', 'gear', 'Settings'],
];

export default function FamilyApp() {
  const [path, setPath] = useState(window.location.pathname);
  const [token, setToken] = useState(familyToken());
  // First-time setup stays on screen through all its steps (connect phone, alerts),
  // even though the sign-in token exists from the first step on.
  const [onboarding, setOnboarding] = useState(!familyToken());
  const [state, setState] = useState(null);
  const [offline, setOffline] = useState(false);
  const [health, setHealth] = useState({});
  const [toast, setToast] = useState(null);
  const [liveCall, setLiveCall] = useState(null); // a protected call being checked right now (status only)
  const clearLive = useCallback(() => setLiveCall(null), []);

  const nav = useCallback((to) => {
    window.history.pushState(null, '', to);
    setPath(new URL(to, window.location.origin).pathname);
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    setManifest('/family.webmanifest', '#FFFBF5');
    document.title = 'Second Voice Family';
    registerSW();
    familyApi.health().then(setHealth).catch(() => {});
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener('popstate', onPop);
    // A tapped notification while the app is open
    const onMsg = (e) => e.data?.type === 'open' && nav(new URL(e.data.url).pathname);
    navigator.serviceWorker?.addEventListener('message', onMsg);
    return () => {
      window.removeEventListener('popstate', onPop);
      navigator.serviceWorker?.removeEventListener('message', onMsg);
    };
  }, [nav]);

  const refresh = useCallback(async () => {
    if (!familyToken()) return;
    try {
      setState(await familyApi.state());
      setOffline(false);
    } catch (err) {
      if (err.status === 401) {
        signOut();
        setToken(null);
        setOnboarding(true);
        setState(null);
      } else setOffline(true);
    }
  }, []);

  // Live updates while the app is open, plus a slow poll as a safety net.
  useEffect(() => {
    if (!token) return undefined;
    refresh();
    const stop = familyApi.live({
      alert: (a) => {
        refresh();
        setToast({
          kind: a.risk,
          money: a.moneyAtRisk === true, // golden hour: a code or app had already gone to the caller
          text: a.moneyAtRisk
            ? 'They already gave a code or installed an app. Act in the next hour.'
            : `${RISK[a.risk]?.label || 'Alert'}: ${a.summary || a.reason}`,
          to: `/family/alert/${a.id}`,
        });
      },
      checkin: (c) => {
        refresh();
        if (c.needsHelp) setToast({ kind: 'scam', text: `Needs you: ${c.note || 'said they are not well'}`, to: '/family' });
      },
      guard: (g) => setLiveCall(g),
      missed: refresh,
      reply: refresh,
      deleted: refresh, // another member deleted the household: the next refresh signs out
      // The partner (bank, care home) warned every enrolled elder about a rising scam.
      warning: (w) =>
        setToast({
          kind: 'info',
          title: `A warning from ${w.from}`,
          text: `They told your parent’s phone, out loud, about “${SCAM_TYPE_LABEL[w.scamType] || 'scam'}” calls going around.`,
          to: '/family',
        }),
    });
    const poll = setInterval(refresh, 30000);
    return () => {
      stop();
      clearInterval(poll);
    };
  }, [token, refresh]);

  // News (not an alert) goes away by itself.
  useEffect(() => {
    if (toast?.kind !== 'info') return undefined;
    const id = setTimeout(() => setToast(null), 9000);
    return () => clearTimeout(id);
  }, [toast]);

  const signedIn = (t) => {
    setFamilyToken(t);
    setToken(t);
  };
  // A number shared into the app before signing in waits through setup, then opens.
  useEffect(() => {
    if ((!token || onboarding) && path.startsWith('/family/flag') && window.location.search) {
      try {
        sessionStorage.setItem('sv.pendingFlag', window.location.search);
      } catch {
        /* private mode */
      }
    }
  }, [path, token, onboarding]);
  const afterSignIn = () => {
    let pending = null;
    try {
      pending = sessionStorage.getItem('sv.pendingFlag');
      sessionStorage.removeItem('sv.pendingFlag');
    } catch {
      /* private mode */
    }
    nav(pending ? `/family/flag${pending}` : '/family');
  };
  // Sign out (or leave the demo): notifications for this family stop on this phone too.
  const leave = async () => {
    await signOutFully();
    setToken(null);
    setOnboarding(true);
    setState(null);
    nav(window.location.search.includes('org=') ? `/family${window.location.search}` : '/family');
  };

  if (path.startsWith('/family/join')) {
    const code = new URLSearchParams(window.location.search).get('code') || '';
    return (
      <div className="fam">
        <Join
          code={code}
          onJoined={(t) => {
            signedIn(t);
            setOnboarding(false); // invited members skip the parent setup
            afterSignIn();
          }}
        />
      </div>
    );
  }

  if (!token || onboarding) {
    return (
      <div className="fam">
        <Onboarding
          onSignedIn={signedIn}
          onDone={() => {
            setOnboarding(false);
            afterSignIn();
          }}
          health={health}
        />
      </div>
    );
  }

  if (!state) {
    return (
      <div className="fam">
        <div className="f-page">
          <div className="waiting" style={{ marginTop: 40 }}>
            <span className="spin" /> {offline ? 'No connection. Retrying…' : 'Loading…'}
          </div>
        </div>
      </div>
    );
  }

  const newAlerts = state.alerts.filter((a) => a.status === 'new').length;
  const alertMatch = path.match(/^\/family\/alert\/([\w-]+)/);
  let screen;
  // key: a different alert gets a fresh page, never the previous alert's complaint or replies.
  if (alertMatch) screen = <AlertDetail key={alertMatch[1]} id={alertMatch[1]} state={state} nav={nav} refresh={refresh} health={health} />;
  else if (path.startsWith('/family/alerts')) screen = <AlertsList state={state} nav={nav} />;
  else if (path.startsWith('/family/library')) screen = <Library state={state} />;
  else if (path.startsWith('/family/flag')) {
    // Shared into the app (Android share sheet) from an SMS, WhatsApp or the call log.
    const q = new URLSearchParams(window.location.search);
    const shared = findNumber([q.get('text'), q.get('title'), q.get('url')].join(' '));
    screen = (
      <div className="f-page narrow-bottom">
        <div className="f-top">
          <button type="button" className="icon-btn" onClick={() => nav('/family')} aria-label="Back">
            <Icon name="back" />
          </button>
          <h1>Flag a scam number</h1>
        </div>
        <div className="card-f">
          <p className="muted small" style={{ marginTop: 0 }}>
            {shared ? 'We found this number in what you shared. ' : ''}Flag it once and every family and partner who checks it
            is warned. Only a masked form is ever shown.
          </p>
          <ReportNumber elderName={state.household.elderName} initial={shared} />
        </div>
      </div>
    );
  }
  else if (path.startsWith('/family/settings'))
    screen = (
      <Settings
        state={state}
        nav={nav}
        refresh={refresh}
        onSignOut={leave}
        onDeleted={() => {
          signOut();
          setToken(null);
          setOnboarding(true);
          setState(null);
          nav('/family');
        }}
      />
    );
  else if (path.startsWith('/family/connect'))
    screen = (
      <div className="f-page narrow-bottom">
        <div className="f-top">
          <button type="button" className="icon-btn" onClick={() => nav('/family')} aria-label="Back">
            <Icon name="back" />
          </button>
          <h1>Connect {state.household.elderName}’s phone</h1>
        </div>
        <Connect
          elderName={state.household.elderName}
          initialDevices={state.devices.length}
          onPaired={() => {
            refresh();
            nav('/family');
          }}
        />
      </div>
    );
  else
    screen = (
      <Home
        state={state}
        nav={nav}
        refresh={refresh}
        offline={offline}
        onLeaveDemo={leave}
        enrollCode={new URLSearchParams(window.location.search).get('org')}
      />
    );

  return (
    <div className="fam">
      {liveCall && <LiveCall call={liveCall} elderName={state.household.elderName} onClose={clearLive} />}
      {toast && (
        <div className="toast">
          <button
            type="button"
            className={`urgent ${toast.kind === 'scam' ? '' : 'amber'} ${toast.money ? 'money' : ''}`}
            onClick={() => {
              setToast(null);
              nav(toast.to);
            }}
          >
            <Icon name={toast.kind === 'scam' ? 'stop' : 'alert'} size={30} />
            <span className="grow">
              <strong>
                {toast.money ? `🚨 ${state.household.elderName}: money may be at risk` : toast.title || `${state.household.elderName} needs a look`}
              </strong>
              {toast.text}
            </span>
          </button>
        </div>
      )}
      {screen}
      {!alertMatch && !path.startsWith('/family/connect') && (
        <nav className="f-nav" aria-label="Family app">
          <div className="f-nav-inner">
            {TABS.map(([to, icon, label]) => {
              const on = to === '/family' ? path === '/family' || path === '/family/' : path.startsWith(to);
              return (
                <button key={to} type="button" className={on ? 'on' : ''} onClick={() => nav(to)} aria-current={on ? 'page' : undefined}>
                  <Icon name={icon} />
                  {label}
                  {to === '/family/alerts' && newAlerts > 0 && <span className="count">{newAlerts}</span>}
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
}

/** A protected call in progress on the elder's phone: which piece of the call, and the verdict. No words. */
function LiveCall({ call, elderName, onClose }) {
  const done = call.phase === 'ended' || call.phase === 'scam';
  useEffect(() => {
    // Gone after a verdict, or if the phone stops reporting (call dropped, app closed).
    const id = setTimeout(onClose, done ? (call.phase === 'scam' ? 20000 : 8000) : 45000);
    return () => clearTimeout(id);
  }, [call, done, onClose]);
  const where = call.line === 'phone' ? 'the Second Voice phone line' : 'a protected call';
  let text;
  if (call.phase === 'scam' && call.of === 1) text = `Scam caller stopped before ${elderName}'s phone even rang. They heard "busy, call back later".`;
  else if (call.phase === 'scam') text = `Scam stopped. The caller was told goodbye and the call was ended. Checked ${call.piece} ${call.sec || 15}-second piece${call.piece === 1 ? '' : 's'}.`;
  else if (call.phase === 'ended') text = call.risk === 'safe' ? 'Call checked: it looked safe.' : 'The call ended.';
  else if (call.phase === 'screening') text = `Second Voice answered first and is checking the caller · ${elderName}'s phone is not ringing yet`;
  else if (call.phase === 'ringing') text = `Checked. ${elderName}'s phone is ringing now`;
  else if (call.phase === 'checking') text = `Checking ${call.sec || 15}-second piece ${call.piece} of ${call.of} · only the caller's voice · nothing stored`;
  else text = `Listening for scam signs · only the caller's voice · nothing stored`;
  return (
    <div className={`live-call ${call.phase === 'scam' ? 'scam' : done ? 'done' : ''}`} role="status">
      <span className="live-dot" aria-hidden="true" />
      <span className="grow">
        <strong>{call.phase === 'scam' ? `🚫 ${elderName}: scam call blocked` : call.phase === 'screening' ? `🛡️ A call to ${elderName} is being screened` : `📞 ${elderName} is on ${where}`}</strong>
        {text}
      </span>
    </div>
  );
}
