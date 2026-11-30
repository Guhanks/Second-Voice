import { useCallback, useEffect, useRef, useState } from 'react';
import Home from './screens/Home.jsx';
import Listening from './screens/Listening.jsx';
import Result from './screens/Result.jsx';
import Setup from './screens/Setup.jsx';
import History from './screens/History.jsx';
import Guide from './screens/Guide.jsx';
import Wizard from './screens/Wizard.jsx';
import TabBar from './screens/TabBar.jsx';
import { fetchNewReplies, markHeard, playReply } from './lib/replies.js';
import { loadSettings, saveSettings } from './lib/settings.js';
import { runSession } from './lib/session.js';
import { clearSpeechCache, prefetchSpeech, speak, stopSpeaking } from './lib/tts.js';
import { LANGS, detectLanguage } from './lib/languages.js';
import { t } from './lib/i18n.js';
import { loadDemoCase } from './lib/demo.js';

const params = new URLSearchParams(window.location.search);
const DEMO_PARAM = params.get('demo'); // "1" = canned verdicts, "live" = real API on demo transcripts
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
const wizardDone = () => {
  try {
    return localStorage.getItem(WIZARD_KEY) === '1';
  } catch {
    return true; // storage blocked: never trap anyone in the wizard
  }
};
const ROUTES = { '#setup': 'setup', '#history': 'history', '#guide': 'guide', '#welcome': 'wizard' };

// First launch opens the setup wizard (skipped in demo links, so judges land on the button).
const getRoute = () => ROUTES[window.location.hash] || (!wizardDone() && !DEMO_PARAM ? 'wizard' : 'app');

export default function App() {
  const [route, setRoute] = useState(getRoute);
  const [settings, setSettings] = useState(loadSettings);
  const [screen, setScreen] = useState('home');
  const [lang, setLang] = useState(settings.lang);
  const [ui, setUi] = useState(EMPTY_UI);
  const [verdict, setVerdict] = useState(null);
  const [alert, setAlert] = useState(null);
  const [asking, setAsking] = useState(false);

  const [reply, setReply] = useState(null); // unplayed family reply, shown on Home
  const [playingReply, setPlayingReply] = useState(false);
  const sessionRef = useRef(null);
  const answerRef = useRef(null);
  const greetedAt = useRef(0);
  const demoIndex = useRef(Number(params.get('case') || 0));

  useEffect(() => {
    const onHash = () => {
      // Leaving for Setup ends any running session: no mic or voice in the background.
      sessionRef.current?.abort();
      sessionRef.current = null;
      stopSpeaking();
      setScreen('home');
      setRoute(getRoute());
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Step 1: spoken prompt on open. Browsers usually block speech until the first
  // tap; if so, the greeting is spoken on that tap instead.
  useEffect(() => {
    if (route !== 'app') return;
    speak(t(settings.lang, 'greet'), settings.lang, { mode: settings.voiceMode }).then((ok) => {
      if (ok) greetedAt.current = Date.now();
    });
  }, [route, settings.lang, settings.voiceMode]);

  useEffect(() => {
    if (route !== 'app' || screen !== 'home') return undefined;
    const ctl = new AbortController();
    const check = () => fetchNewReplies(settings, { signal: ctl.signal }).then((list) => setReply(list[0] || null));
    check();
    const id = setInterval(check, 20000);
    return () => {
      clearInterval(id);
      ctl.abort();
    };
  }, [route, screen, settings]);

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

  useEffect(() => {
    document.documentElement.lang = LANGS[lang]?.bcp47 || 'en';
  }, [lang]);

  const goHome = useCallback(() => {
    sessionRef.current?.abort();
    sessionRef.current = null;
    stopSpeaking();
    clearSpeechCache();
    answerRef.current?.(null);
    answerRef.current = null;
    setAsking(false);
    // Discard everything from the session: transcript, verdict, alert status.
    setVerdict(null);
    setAlert(null);
    setUi(EMPTY_UI);
    setLang(settings.lang);
    setScreen('home');
  }, [settings.lang]);

  const start = useCallback(
    async (demo) => {
      if (sessionRef.current) return;
      const ctl = new AbortController();
      sessionRef.current = ctl;
      setUi(EMPTY_UI);
      const io = {
        signal: ctl.signal,
        screen: setScreen,
        show: (patch) => setUi((u) => ({ ...u, ...patch })),
        activity: () => setUi((u) => ({ ...u, heardTick: u.heardTick + 1 })),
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
        setVerdict,
        setAlert,
        greetedRecently: () => Date.now() - greetedAt.current < 60000,
        home: goHome,
      };
      try {
        const demoCase = demo || DEMO_PARAM ? await loadDemoCase(demoIndex.current++, DEMO_PARAM === 'live') : null;
        await runSession(io, { settings, demoCase });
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
      }
    },
    [settings, goHome],
  );

  const onAnswer = useCallback((answer) => {
    const resolve = answerRef.current;
    answerRef.current = null;
    setAsking(false);
    stopSpeaking();
    resolve?.(answer);
  }, []);

  const save = (s) => {
    const ok = saveSettings(s);
    setSettings(s);
    setLang(s.lang);
    return ok;
  };

  if (route === 'wizard') {
    return (
      <Wizard
        settings={settings}
        onSave={save}
        onFinish={() => {
          try {
            localStorage.setItem(WIZARD_KEY, '1');
          } catch {
            /* ignore */
          }
          if (window.location.hash) window.location.hash = '';
          else setRoute('app');
        }}
      />
    );
  }

  if (route !== 'app') {
    return (
      <div className="app with-tabs">
        {route === 'setup' && <Setup settings={settings} onSave={save} onRunWizard={() => (window.location.hash = '#welcome')} />}
        {route === 'history' && <History />}
        {route === 'guide' && <Guide settings={settings} />}
        <TabBar route={route} />
      </div>
    );
  }

  return (
    <div className={`app ${screen === 'home' ? 'with-tabs' : ''}`} dir={LANGS[lang]?.rtl ? 'rtl' : 'ltr'}>
      {screen === 'home' && (
        <Home
          lang={settings.lang}
          onTap={() => start(false)}
          onLongPress={() => start(true)}
          reply={reply}
          onPlayReply={playFamilyReply}
          playingReply={playingReply}
        />
      )}
      {screen === 'home' && <TabBar route="app" />}
      {screen === 'listening' && <Listening lang={lang} ui={ui} asking={asking} onAnswer={onAnswer} onHome={goHome} />}
      {screen === 'result' && (
        <Result
          lang={lang}
          ui={ui}
          verdict={verdict}
          alert={alert}
          asking={asking}
          onAnswer={onAnswer}
          onHome={goHome}
          settings={settings}
        />
      )}
    </div>
  );
}
