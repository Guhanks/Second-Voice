// The elder's app (/app). One big button for "is this call a scam?", plus
// everyday companions: daily check-in, call family, stories. When paired with
// the family's app, its language and family come from the household, alerts go
// to every family phone, and family messages are spoken aloud as they arrive.
import { useCallback, useEffect, useRef, useState } from 'react';
import Home from './screens/Home.jsx';
import Listening from './screens/Listening.jsx';
import CallGuard from './screens/CallGuard.jsx';
import Result from './screens/Result.jsx';
import Setup from './screens/Setup.jsx';
import Story from './screens/Story.jsx';
import PairCode from './screens/PairCode.jsx';
import History from './screens/History.jsx';
import Guide from './screens/Guide.jsx';
import Wizard from './screens/Wizard.jsx';
import TabBar from './screens/TabBar.jsx';
import { fetchNewReplies, markHeard, playReply } from './lib/replies.js';
import { loadSettings, saveSettings } from './lib/settings.js';
import { runSession } from './lib/session.js';
import { runCheckin } from './lib/checkinFlow.js';
import { runCallGuard } from './lib/callGuard.js';
import { clearSpeechCache, prefetchSpeech, speak, stopSpeaking } from './lib/tts.js';
import { LANGS, detectLanguage } from './lib/languages.js';
import { t } from './lib/i18n.js';
import { loadDemoCase } from './lib/demo.js';
import { releaseMic } from './lib/recorder.js';
import { cachedProfile, deviceApi, deviceToken, loadProfile, pairWithCode, unpair } from './lib/deviceApi.js';
import { store, telHref } from './lib/http.js';
import { registerSW, setManifest } from './lib/pwa.js';

const setLevel = (v) => document.documentElement.style.setProperty('--level', v.toFixed(3));

const params = new URLSearchParams(window.location.search);
const DEMO_PARAM = params.get('demo'); // "1" = canned verdicts, "live" = real API on demo transcripts
const PAIR_PARAM = params.get('pair'); // from the QR code shown in the Family app
const EMPTY_UI = {
  mode: 'listen',
  caption: '',
  interim: '',
  heardTick: 0,
  speaking: false,
  playingVoice: false,
  finished: false,
  waitingReply: false,
  familyReply: null,
};

const WIZARD_KEY = 'second-voice.setupDone';
let pairAttempted = false; // a pairing code is single-use: try it once, even if React mounts twice (dev)
const wizardDone = () => {
  try {
    return localStorage.getItem(WIZARD_KEY) === '1';
  } catch {
    return true; // storage blocked: never trap anyone in the wizard
  }
};
const ROUTES = { '#setup': 'setup', '#history': 'history', '#guide': 'guide', '#welcome': 'wizard' };

// First launch opens the setup wizard, except: demo links (judges land on the
// button), and phones connected through the Family app (the family already set it up).
const getRoute = () =>
  ROUTES[window.location.hash] || (!wizardDone() && !DEMO_PARAM && !PAIR_PARAM && !deviceToken() ? 'wizard' : 'app');

/** Settings as the session needs them: the household's, when this phone is paired. */
function effectiveSettings(local, profile) {
  if (!profile) return local;
  const fam = profile.family?.[0] || {};
  return {
    ...local,
    lang: profile.elderLang || local.lang,
    voiceMode: profile.voiceMode || local.voiceMode,
    guardSpeaks: profile.guardSpeaks !== false,
    elderName: profile.elderName,
    contactName: fam.name || '',
    phone: fam.phone || '',
    chatId: '', // paired phones alert the household, not a Telegram chat
  };
}

export default function App() {
  const [route, setRoute] = useState(getRoute);
  const [localSettings, setLocalSettings] = useState(loadSettings);
  const [profile, setProfile] = useState(cachedProfile);
  const settings = effectiveSettings(localSettings, profile);
  const [screen, setScreen] = useState(PAIR_PARAM ? 'pairing' : 'home');
  const [lang, setLang] = useState(settings.lang);
  const [ui, setUi] = useState(EMPTY_UI);
  const [verdict, setVerdict] = useState(null);
  const [alert, setAlert] = useState(null);
  const [asking, setAsking] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [message, setMessage] = useState(null); // a family member's message on screen
  const [health, setHealth] = useState({});
  const [reply, setReply] = useState(null); // unplayed Telegram reply (unpaired phones), shown on Home
  const [playingReply, setPlayingReply] = useState(false);

  const sessionRef = useRef(null);
  const answerRef = useRef(null);
  const choiceRef = useRef(null);
  const guardStopRef = useRef(null); // Call Guard's Stop button
  const goHomeRef = useRef(null);
  const afterHash = useRef(null); // the screen to show after a hash change we caused
  const screenRef = useRef(screen);
  screenRef.current = screen;
  const greetedAt = useRef(0);
  const lastPulse = useRef(0);
  const pendingMessages = useRef([]);
  const demoIndex = useRef(Number(params.get('case') || 0));

  useEffect(() => {
    setManifest('/app.webmanifest', '#0a0f1c');
    document.title = 'Second Voice';
    registerSW();
    deviceApi.health().then(setHealth).catch(() => {});
  }, []);

  // Connect by QR (/app?pair=CODE), or refresh the household profile.
  useEffect(() => {
    (async () => {
      if (PAIR_PARAM && !pairAttempted) {
        pairAttempted = true;
        window.history.replaceState(null, '', '/app');
        try {
          const p = await pairWithCode(PAIR_PARAM);
          setProfile(p);
          setLang(p.elderLang);
          setScreen('paired');
        } catch (err) {
          setScreen(err.code === 'code_invalid_or_expired' ? 'pair-expired' : 'pair');
        }
        return;
      }
      if (PAIR_PARAM) return;
      if (deviceToken()) setProfile(await loadProfile());
    })();
  }, []);

  useEffect(() => {
    const onHash = () => {
      // Leaving for Setup (or the Android back button) ends any running session
      // completely: no mic or voice in the background, no stale buttons.
      goHomeRef.current?.();
      if (afterHash.current) setScreen(afterHash.current);
      afterHash.current = null;
      setRoute(getRoute());
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Optional Telegram channel (phones not paired with the Family app): offer the
  // family's voice/text reply on the home screen.
  useEffect(() => {
    if (route !== 'app' || screen !== 'home' || profile || !health.telegramReplies) return undefined;
    const ctl = new AbortController();
    const check = () => fetchNewReplies(settings, { signal: ctl.signal }).then((list) => setReply(list[0] || null));
    check();
    const id = setInterval(check, 20000);
    return () => {
      clearInterval(id);
      ctl.abort();
    };
  }, [route, screen, Boolean(profile), health.telegramReplies, settings.chatId]);

  const playFamilyReply = useCallback(async () => {
    if (!reply || playingReply) return;
    setPlayingReply(true);
    try {
      await speak(t(settings.lang, 'replyFrom', { name: reply.from }), settings.lang, { mode: settings.voiceMode });
      if (reply.kind === 'voice') await playReply(settings, reply);
      else {
        markHeard(reply.id);
        await speak(reply.text, detectLanguage(reply.text, settings.lang), { mode: settings.voiceMode });
      }
    } finally {
      setPlayingReply(false);
      const rest = await fetchNewReplies(settings);
      setReply(rest[0] || null);
    }
  }, [reply, playingReply, settings]);

  // Spoken prompt on open. Browsers usually block speech until the first tap;
  // if so, the greeting is spoken on that tap instead.
  useEffect(() => {
    if (route !== 'app' || screen !== 'home') return;
    speak(t(settings.lang, 'greet'), settings.lang, { mode: settings.voiceMode }).then((ok) => {
      if (ok) greetedAt.current = Date.now();
    });
  }, [route, settings.lang, settings.voiceMode]);

  useEffect(() => {
    document.documentElement.lang = LANGS[lang]?.bcp47 || 'en';
  }, [lang]);
  // The family changed the language (e.g. to Urdu): follow it, unless a check is running.
  useEffect(() => {
    if (!sessionRef.current) setLang(settings.lang);
  }, [settings.lang]);

  // Text size chosen by the family in their app.
  useEffect(() => {
    document.documentElement.style.setProperty('--text-scale', String(profile?.textScale || 1));
  }, [profile?.textScale]);

  // A family member's message: shown big and spoken aloud (after any session in progress).
  const deliverMessage = useCallback(
    (m) => {
      setMessage(m);
      speak(`${t(settings.lang, 'replyFrom', { name: m.by })}. ${m.text}`, settings.lang, { mode: settings.voiceMode });
    },
    [settings.lang, settings.voiceMode],
  );
  // A partner's spoken warning ("many fake police calls this week"): fixed text in the
  // elder's language, delivered like a family message, once per warning.
  const deliverWarning = useCallback(
    (w) => {
      if (!w?.id || store.get('sv.warning.heard') === w.id || Date.now() - (w.at || 0) > 48 * 3600000) return;
      store.set('sv.warning.heard', w.id);
      const L = settings.lang;
      const key = `warn_${w.scamType}`;
      const line = t(L, key) === key ? t(L, 'warn_other') : t(L, key);
      const m = { by: w.from, text: `${line} ${t(L, 'warnRule')}` };
      if (sessionRef.current || screenRef.current === 'story') pendingMessages.current.push(m);
      else deliverMessage(m);
    },
    [settings.lang, deliverMessage],
  );
  useEffect(() => {
    if (!profile || !deviceToken()) return undefined;
    return deviceApi.live({
      reply: (m) => {
        // During a check or a story, the message waits: it would be cut off or recorded.
        if (sessionRef.current || screenRef.current === 'story') pendingMessages.current.push(m);
        else deliverMessage(m);
      },
      warning: (w) => deliverWarning(w),
      // The family deleted their household on Second Voice: this phone is no longer paired.
      deleted: () => {
        unpair();
        setProfile(null);
        goHomeRef.current?.();
      },
    });
  }, [Boolean(profile), deliverMessage, deliverWarning]);
  // Sent while this phone was off: heard when the app is next opened.
  useEffect(() => {
    if (profile?.warning && screen === 'home') deliverWarning(profile.warning);
  }, [profile?.warning?.id, screen === 'home', deliverWarning]);

  // A gentle reminder from 30 minutes before the check-in time, so the family
  // isn't told "missed" just because the elder forgot. Once a day, on the home screen.
  const [nudge, setNudge] = useState(false);
  useEffect(() => {
    if (!profile?.checkinBy || profile.checkedInToday) {
      setNudge(false);
      return undefined;
    }
    const check = () => {
      const ist = new Date(Date.now() + 19800000).toISOString(); // India time
      const [h, m] = profile.checkinBy.split(':').map(Number);
      const due = h * 60 + m;
      const nowMin = Number(ist.slice(11, 13)) * 60 + Number(ist.slice(14, 16));
      if (nowMin < due - 30 || nowMin > due + 180) return;
      setNudge(true);
      const day = ist.slice(0, 10);
      if (store.get('sv.checkin.nudged') === day || sessionRef.current || screenRef.current !== 'home') return;
      store.set('sv.checkin.nudged', day);
      const L = settings.lang;
      speak(t(L, 'checkinNudge', { tile: t(L, 'checkinTile') }), L, { mode: settings.voiceMode });
    };
    const first = setTimeout(check, 8000); // after the greeting, never over it
    const id = setInterval(check, 60000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [profile?.checkinBy, profile?.checkedInToday, settings.lang, settings.voiceMode]);

  const flushMessages = () => {
    const m = pendingMessages.current.pop();
    pendingMessages.current = [];
    if (m) deliverMessage(m);
  };

  const goHome = useCallback(() => {
    sessionRef.current?.abort();
    sessionRef.current = null;
    stopSpeaking();
    clearSpeechCache();
    releaseMic();
    setLevel(0);
    answerRef.current?.(null);
    answerRef.current = null;
    choiceRef.current?.(null); // a check-in waiting for a tap ends now, not 45 s later
    choiceRef.current = null;
    guardStopRef.current = null;
    setAsking(false);
    setChoosing(false);
    // Discard everything from the session: transcript, verdict, alert status.
    setVerdict(null);
    setAlert(null);
    setUi(EMPTY_UI);
    setLang(settings.lang);
    setScreen('home');
  }, [settings.lang]);
  goHomeRef.current = goHome;

  const makeIo = (ctl) => ({
    signal: ctl.signal,
    screen: setScreen,
    show: (patch) => setUi((u) => ({ ...u, ...patch })),
    activity: () => setUi((u) => ({ ...u, heardTick: u.heardTick + 1 })),
    // Live voice level (0..1): drives the orb through a CSS variable, pulses the bars.
    level: (v) => {
      setLevel(v);
      const now = performance.now();
      if (v > 0.15 && now - lastPulse.current > 300) {
        lastPulse.current = now;
        setUi((u) => ({ ...u, heardTick: u.heardTick + 1 }));
      }
    },
    say: async (text, code) => {
      setLang(code);
      // `speaking` lets the screen show the mic is NOT open yet, so nobody talks over the app.
      setUi((u) => ({ ...u, speaking: true, caption: u.mode === 'result' ? u.caption : text }));
      try {
        await speak(text, code, { signal: ctl.signal, mode: settings.voiceMode });
      } finally {
        setUi((u) => ({ ...u, speaking: false }));
      }
    },
    prefetch: (text, code) => prefetchSpeech(text, code, settings.voiceMode),
    waitButton: () =>
      new Promise((resolve) => {
        answerRef.current = resolve;
        setAsking(true);
      }),
    clearButton: () => {
      answerRef.current = null;
      setAsking(false);
    },
    waitChoice: () =>
      new Promise((resolve) => {
        choiceRef.current = resolve;
        setChoosing(true);
      }),
    clearChoice: () => {
      choiceRef.current = null;
      setChoosing(false);
    },
    setVerdict,
    setAlert,
    greetedRecently: () => Date.now() - greetedAt.current < 60000,
    home: goHome,
    paired: Boolean(profile),
    telegramOn: health.telegramReplies === true,
    reportCheck: (body) => deviceApi.reportCheck(body),
    // The family's recorded voice: from the household when paired.
    hasTrustedVoice: profile ? async () => Boolean(profile.hasVoice) : undefined,
    playTrustedVoice: profile
      ? async (signal) => {
          const url = await deviceApi.voiceAudio({ signal }); // the token goes in a header, not the URL
          if (!url || signal.aborted) return url && URL.revokeObjectURL(url);
          await new Promise((resolve) => {
            const a = new Audio(url);
            const done = () => resolve();
            a.onended = done;
            a.onerror = done;
            signal.addEventListener('abort', () => {
              a.pause();
              done();
            });
            a.play().catch(done);
          });
          URL.revokeObjectURL(url);
        }
      : undefined,
    checkedIn: () => setProfile((p) => (p ? { ...p, checkedInToday: true } : p)),
    onGuardStop: (fn) => {
      guardStopRef.current = fn;
    },
  });

  const run = useCallback(
    async (job) => {
      if (sessionRef.current) return;
      const ctl = new AbortController();
      sessionRef.current = ctl;
      stopSpeaking(); // a greeting or message still playing would be recorded
      setUi(EMPTY_UI);
      setMessage(null);
      try {
        await job(makeIo(ctl), ctl);
      } catch (err) {
        if (!ctl.signal.aborted) {
          console.error(err);
          // A failed session must still end with safe advice, never a frozen screen.
          const code = settings.lang;
          answerRef.current = null;
          setAsking(false);
          setVerdict({ risk: 'suspicious', spoken_reply: t(code, 'unclear'), reason: 'Internal error', source: 'error' });
          setUi({ ...EMPTY_UI, mode: 'result', finished: true });
          setScreen('result');
          speak(t(code, 'unclear'), code, { mode: settings.voiceMode });
        }
      } finally {
        if (sessionRef.current === ctl) sessionRef.current = null;
        // Never leave the microphone (and its indicator) on after a session, unless a
        // new session has already started and is using it.
        if (!sessionRef.current) {
          releaseMic();
          setLevel(0);
          setTimeout(flushMessages, 300);
        }
      }
    },
    [settings, goHome, profile, health],
  );

  const startCheck = (demo) =>
    run(async (io) => {
      const demoCase = demo || DEMO_PARAM ? await loadDemoCase(demoIndex.current++, DEMO_PARAM === 'live') : null;
      await runSession(io, { settings, demoCase });
    });

  // "Listen to my call": only on the elder's tap, only while the screen is open.
  const startGuard = () => run((io) => runCallGuard(io, { settings }));

  const startCheckin = () =>
    run(async (io) => {
      const outcome = await runCheckin(io, { lang: settings.lang, name: settings.contactName || '' });
      if (!io.signal.aborted) {
        if (outcome === 'done') loadProfile().then((p) => p && setProfile(p));
        goHome();
      }
    });

  const onAnswer = useCallback((answer) => {
    const resolve = answerRef.current;
    answerRef.current = null;
    setAsking(false);
    stopSpeaking();
    resolve?.(answer);
  }, []);

  const onChoice = useCallback((choice) => {
    const resolve = choiceRef.current;
    choiceRef.current = null;
    setChoosing(false);
    stopSpeaking();
    resolve?.(choice);
  }, []);

  // Settings stored on this phone (used when it isn't paired with the Family app).
  const save = (s) => {
    const ok = saveSettings(s);
    setLocalSettings(s);
    setLang(s.lang);
    return ok;
  };

  const finishWizard = (next = 'home') => {
    try {
      localStorage.setItem(WIZARD_KEY, '1');
    } catch {
      /* ignore */
    }
    setScreen(next);
    if (window.location.hash) {
      afterHash.current = next; // the hash change resets to Home; come back to `next`
      window.location.hash = '';
    } else setRoute('app');
  };

  if (route === 'wizard') {
    return (
      <div className="app">
        <Wizard
          settings={localSettings}
          onSave={save}
          onFinish={() => finishWizard('home')}
          onConnect={() => finishWizard('pair')} // the recommended path: the family connects this phone
        />
      </div>
    );
  }

  // Paired phones are run from the family's app: no tab bar, just the button and tiles.
  const showTabs = !profile;

  if (route !== 'app') {
    return (
      <div className={`app ${showTabs ? 'with-tabs' : ''}`}>
        {route === 'setup' && (
          <Setup
            settings={localSettings}
            onSave={save}
            onRunWizard={() => (window.location.hash = '#welcome')}
            profile={profile}
            onUnpair={() => {
              unpair();
              setProfile(null);
              window.location.hash = '';
            }}
          />
        )}
        {route === 'history' && <History />}
        {route === 'guide' && <Guide settings={settings} />}
        {showTabs && <TabBar route={route} />}
      </div>
    );
  }

  const L = settings.lang;
  const callHref = telHref(settings.phone);
  const choices = choosing
    ? [
        { key: 'well', emoji: '😊', label: t(L, 'feelWell') },
        { key: 'okay', emoji: '😐', label: t(L, 'feelOkay') },
        { key: 'help', emoji: '🆘', label: t(L, 'feelHelp') },
      ]
    : null;

  return (
    <div className={`app ${screen === 'home' && showTabs ? 'with-tabs' : ''}`} dir={LANGS[lang]?.rtl ? 'rtl' : 'ltr'}>
      {screen === 'home' && (
        <Home
          lang={L}
          profile={profile}
          checkedIn={profile?.checkedInToday}
          nudge={nudge}
          callHref={callHref}
          onTap={() => startCheck(false)}
          onLongPress={() => startCheck(true)}
          onCheckin={startCheckin}
          onGuard={startGuard}
          onStories={() => {
            stopSpeaking();
            setScreen('story');
          }}
          onConnect={() => setScreen('pair')}
          reply={reply}
          onPlayReply={playFamilyReply}
          playingReply={playingReply}
        />
      )}
      {screen === 'home' && showTabs && <TabBar route="app" />}
      {(screen === 'listening' || screen === 'checkin') && (
        <Listening lang={lang} ui={ui} asking={asking} onAnswer={onAnswer} onHome={goHome} choices={choices} onChoice={onChoice} />
      )}
      {screen === 'guard' && (
        <CallGuard lang={lang} ui={ui} onStop={() => guardStopRef.current?.()} onHome={goHome} />
      )}
      {screen === 'result' && (
        <Result
          lang={lang}
          ui={ui}
          verdict={verdict}
          alert={alert}
          asking={asking}
          onAnswer={onAnswer}
          onHome={goHome}
          emergencyCalls={health.emergencyCalls === true}
          settings={settings}
        />
      )}
      {screen === 'story' && (
        <Story
          lang={L}
          voiceMode={settings.voiceMode}
          onHome={() => {
            goHome();
            setTimeout(flushMessages, 300); // messages that arrived during the story
          }}
        />
      )}
      {(screen === 'pair' || screen === 'pair-expired') && (
        <PairCode
          status={screen === 'pair-expired' ? 'expired' : ''}
          onHome={goHome}
          onPaired={(p) => {
            setProfile(p);
            setScreen('paired');
          }}
        />
      )}
      {screen === 'pairing' && (
        <main className="screen pair">
          <div className="spinner" />
          <p className="caption">Connecting…</p>
        </main>
      )}
      {screen === 'paired' && profile && (
        <main className="screen pair">
          <div className="paired-check">✓</div>
          <h1 className="pair-title">{t(profile.elderLang, 'protectedBy', { name: profile.family?.[0]?.name || '' })}</h1>
          <button
            type="button"
            className="done-btn ready"
            onClick={() => {
              setLang(profile.elderLang);
              setScreen('home');
            }}
          >
            {t(profile.elderLang, 'home')}
          </button>
        </main>
      )}

      {message && (screen === 'home' || screen === 'result') && (
        <button type="button" className="family-message" onClick={() => setMessage(null)}>
          <span className="fm-from">{t(L, 'replyFrom', { name: message.by })}</span>
          <span className={`fm-text ${message.text.length > 120 ? 'long' : ''}`}>{message.text}</span>
          <span className="fm-ok">{t(L, 'home')}</span>
        </button>
      )}
    </div>
  );
}
