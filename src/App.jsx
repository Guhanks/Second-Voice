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
import { releaseMic, startStream } from './lib/recorder.js';
import { cachedProfile, deviceApi, deviceToken, loadProfile, pairWithCode, unpair } from './lib/deviceApi.js';
import { store, telHref } from './lib/http.js';
import { registerSW, setManifest } from './lib/pwa.js';
import InstallPrompt from './screens/InstallPrompt.jsx';
import IncomingCall, { Screening } from './screens/IncomingCall.jsx';
import { afterBlocked, busyLine, connectLine, either, screenCall } from './lib/screenCall.js';
import { answer as answerWebCall, webCallSupported } from './lib/webcall.js';

const setLevel = (v) => document.documentElement.style.setProperty('--level', v.toFixed(3));

const params = new URLSearchParams(window.location.search);
const DEMO_PARAM = params.get('demo'); // "1" = canned verdicts, "live" = real API on demo transcripts
// Presenter phone: holding the big button runs a canned scam call (a stage backup).
// Off for everyone else, so an elder who presses and holds gets a normal check.
// Turn on once with /app?presenter=1 (off again with ?presenter=0).
if (params.has('presenter')) {
  try {
    if (params.get('presenter') === '0') localStorage.removeItem('sv.presenter');
    else localStorage.setItem('sv.presenter', '1');
  } catch {
    /* private mode */
  }
}
const presenterPhone = () => {
  try {
    return Boolean(DEMO_PARAM) || localStorage.getItem('sv.presenter') === '1';
  } catch {
    return Boolean(DEMO_PARAM);
  }
};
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
  ask: '', // which yes/no question is on screen (data-ask, for tests)
  golden: null, // golden-hour steps: a code, PIN or app had already gone to the caller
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
  const [incoming, setIncoming] = useState(null); // a protected call ringing: { id, offer, from }
  const callRef = useRef(null); // the protected call in progress
  const [screening, setScreening] = useState(null); // Second Voice is answering a call first: { from }
  const screenCallRef = useRef(null); // screenIncoming, for the live-event handler
  const pickRef = useRef(null); // resolves the elder's Answer/Decline after screening
  const doneRef = useRef(null); // "I'm done" while the elder is speaking
  const goHomeRef = useRef(null);
  const afterHash = useRef(null); // the screen to show after a hash change we caused
  const screenRef = useRef(screen);
  screenRef.current = screen;
  const greetedAt = useRef(0);
  const lastPulse = useRef(0);
  const pendingMessages = useRef([]);
  const demoIndex = useRef(Number(params.get('case') || 0));

  useEffect(() => {
    setManifest('/app.webmanifest', '#FFFBF5');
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

  // Messages: a family member's reply, or a partner's warning. One on screen at a
  // time, shown big and spoken aloud; the rest wait (family first) while a check,
  // a story or another message is on, so nothing is cut off, recorded or lost.
  const messageRef = useRef(null);
  messageRef.current = message;
  const shownWarnings = useRef(new Set());
  const markWarningHeard = (m) => {
    if (m?.warningId) store.set('sv.warning.heard', m.warningId);
    if (m?.replyId) store.set('sv.reply.heard', m.replyId);
  };
  const showMessage = useCallback(
    (m) => {
      setMessage(m);
      // Heard once spoken. Before the first tap the browser may refuse to speak: then
      // it counts once the elder has seen it and closed it.
      speak(`${t(settings.lang, 'replyFrom', { name: m.by })}. ${m.text}`, settings.lang, { mode: settings.voiceMode }).then(
        (ok) => ok && markWarningHeard(m),
      );
    },
    [settings.lang, settings.voiceMode],
  );
  const queueMessage = useCallback(
    (m) => {
      if (!sessionRef.current && screenRef.current !== 'story' && !messageRef.current) return showMessage(m);
      const q = pendingMessages.current;
      const firstWarning = q.findIndex((x) => x.warningId);
      if (m.warningId || firstWarning < 0) q.push(m);
      else q.splice(firstWarning, 0, m); // family replies go ahead of partner warnings
    },
    [showMessage],
  );
  const nextMessage = () => {
    if (messageRef.current) return; // shown when the one on screen is closed
    const m = pendingMessages.current.shift();
    if (m) showMessage(m);
  };
  const closeMessage = () => {
    markWarningHeard(messageRef.current);
    setMessage(null);
    messageRef.current = null;
    setTimeout(nextMessage, 300);
  };
  // A partner's spoken warning ("many fake police calls this week"): fixed text in the
  // elder's language, once per warning.
  const deliverWarning = useCallback(
    (w) => {
      if (!w?.id || store.get('sv.warning.heard') === w.id || shownWarnings.current.has(w.id)) return;
      if (Date.now() - (w.at || 0) > 48 * 3600000) return;
      shownWarnings.current.add(w.id);
      const L = settings.lang;
      const key = `warn_${w.scamType}`;
      const line = t(L, key) === key ? t(L, 'warn_other') : t(L, key);
      queueMessage({ by: w.from, text: `${line} ${t(L, 'warnRule')}`, warningId: w.id });
    },
    [settings.lang, queueMessage],
  );
  // A family reply: live, or (if the phone was offline or the connection dropped) the
  // newest one from the profile, within 2 hours. Spoken once.
  const shownReplies = useRef(new Set());
  const deliverReply = useCallback(
    (r) => {
      if (!r?.text) return;
      if (r.id && (store.get('sv.reply.heard') === r.id || shownReplies.current.has(r.id))) return;
      if (r.id) shownReplies.current.add(r.id);
      queueMessage({ by: r.by, text: r.text, replyId: r.id });
    },
    [queueMessage],
  );
  // Fresh profile (checked in today, language, family, warnings) when the app comes
  // back to the front and every 15 minutes, so a phone left open overnight stays right.
  // A phone the family removed finds out here (loadProfile unpairs on 401).
  const refreshProfile = useCallback(() => {
    if (!deviceToken() || sessionRef.current) return;
    loadProfile().then((p) => {
      setProfile(p);
      if (!p) goHomeRef.current?.();
    });
  }, []);
  useEffect(() => {
    if (!profile) return undefined;
    const onVisible = () => document.visibilityState === 'visible' && refreshProfile();
    document.addEventListener('visibilitychange', onVisible);
    const id = setInterval(refreshProfile, 15 * 60000);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(id);
    };
  }, [Boolean(profile), refreshProfile]);
  useEffect(() => {
    if (!profile || !deviceToken()) return undefined;
    let connected = false;
    return deviceApi.live({
      hello: () => {
        if (connected) refreshProfile(); // back after a dropped connection: catch up
        connected = true;
      },
      reply: (m) => deliverReply(m),
      // Protected calls (webcall.js): ring, another phone of the household answered, or it ended.
      call: (c) => !sessionRef.current && webCallSupported() && (c.screen ? screenCallRef.current?.(c) : setIncoming(c)),
      'call-taken': ({ id }) => setIncoming((c) => (c?.id === id ? null : c)),
      'call-end': ({ id }) => {
        setIncoming((c) => (c?.id === id ? null : c));
        if (callRef.current?.id === id) pickRef.current?.(false); // hung up while ringing
        if (callRef.current?.id === id) callRef.current.remoteEnded();
      },
      warning: (w) => deliverWarning(w),
      // The family deleted their household, or removed this phone.
      deleted: () => {
        unpair();
        setProfile(null);
        goHomeRef.current?.();
      },
      unauthorized: refreshProfile, // the sign-in stopped working: check, and unpair if so
    });
  }, [Boolean(profile), deliverReply, deliverWarning, refreshProfile]);
  // Sent while this phone was off (or between connections): heard when the app is next
  // open on the home screen, after the greeting. Family replies first.
  useEffect(() => {
    if ((!profile?.warning && !profile?.latestReply) || screen !== 'home') return undefined;
    const id = setTimeout(() => {
      if (profile.latestReply && Date.now() - (profile.latestReply.createdAt || 0) < 2 * 3600000) deliverReply(profile.latestReply);
      if (profile.warning) deliverWarning(profile.warning);
    }, 6000);
    return () => clearTimeout(id);
  }, [profile?.warning?.id, profile?.latestReply?.id, screen === 'home', deliverWarning, deliverReply]);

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
      if (store.get('sv.checkin.nudged') === day || sessionRef.current || screenRef.current !== 'home' || messageRef.current) return;
      const L = settings.lang;
      // Counted once actually spoken (the browser may refuse before the first tap).
      speak(t(L, 'checkinNudge', { tile: t(L, 'checkinTile') }), L, { mode: settings.voiceMode }).then(
        (ok) => ok && store.set('sv.checkin.nudged', day),
      );
    };
    const first = setTimeout(check, 8000); // after the greeting, never over it
    const id = setInterval(check, 60000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [profile?.checkinBy, profile?.checkedInToday, settings.lang, settings.voiceMode]);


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
    doneRef.current = null;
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
      if (ctl.signal.aborted) return; // a cancelled check must not speak over the next one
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
    // tapOnly: the screen says "Tap Yes or No" (Call Guard: only a tap counts).
    waitButton: ({ tapOnly = false } = {}) =>
      new Promise((resolve) => {
        answerRef.current = resolve;
        setAsking(tapOnly ? 'tap' : true);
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
    reportAtRisk: (body) => deviceApi.reportAtRisk(body),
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
    onDoneSpeaking: (fn) => {
      doneRef.current = fn;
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
          setTimeout(nextMessage, 300);
        }
      }
    },
    [settings, goHome, profile, health],
  );

  const checkinJob = async (io) => {
    const outcome = await runCheckin(io, { lang: settings.lang, name: settings.contactName || '' });
    if (io.signal.aborted) return;
    if (outcome !== 'cancelled') loadProfile().then((p) => p && setProfile(p));
    // They spoke of a strange call: check it now, on their own words.
    if (outcome?.scam) return runSession(io, { settings, heard: outcome.scam });
    goHome();
  };

  // Voice shortcuts: after one tap on the big button the elder can also just say
  // "tell me a story", "call my son", "listen to my call" or "I want to check in".
  const callFamily = telHref(settings.phone);
  const routes = ['story', 'listen_call', 'checkin', ...(callFamily ? ['call_family'] : [])];
  const followRoute = (io, route) => {
    if (route === 'listen_call') return runCallGuard(io, { settings });
    if (route === 'checkin') return checkinJob(io);
    stopSpeaking();
    if (route === 'story') return setScreen('story');
    if (route === 'call_family') {
      goHome();
      window.location.href = callFamily; // opens the dialer with the family's number
    }
  };

  const startCheck = (demo) =>
    run(async (io) => {
      const demoCase = demo || DEMO_PARAM ? await loadDemoCase(demoIndex.current++, DEMO_PARAM === 'live') : null;
      const out = await runSession(io, { settings, demoCase, routes });
      if (out?.route && !io.signal.aborted) await followRoute(io, out.route);
    });

  // "Listen to my call": only on the elder's tap, only while the screen is open.
  const startGuard = () => run((io) => runCallGuard(io, { settings }));

  const startCheckin = () => run(checkinJob);

  // A protected call: the call runs through Second Voice, so Call Guard hears both
  // voices from the first second, silently. On a scam, the goodbye goes INTO the call
  // (the caller hears it) and the call ends; then the usual warning, consent and alert.
  // The call is through to the elder: Call Guard keeps listening (the caller only) for
  // the rest of it. On a scam, the goodbye goes INTO the call and the call ends.
  const guardConnectedCall = async (io, call) => {
    const inCall = {
      ...io,
      onScam: call.muteMine,
      guardStatus: (st) => deviceApi.guardStatus(st),
      toCaller: async (text, lang) => {
        await call.sayToCaller(text, lang);
        call.hangUp();
      },
    };
    try {
      await runCallGuard(inCall, { settings, stream: (o) => startStream({ ...o, source: call.callerVoice }) });
    } finally {
      call.hangUp();
      callRef.current = null;
    }
  };

  const answerIncoming = () => {
    const c = incoming;
    setIncoming(null);
    if (!c) return;
    if (c.pick) return c.pick(true); // after screening: the session is already running
    run(async (io) => {
      let call;
      try {
        call = await answerWebCall(c);
      } catch {
        deviceApi.endCall(c.id);
        goHome();
        return;
      }
      callRef.current = { ...call, id: c.id };
      call.onEnded(() => guardStopRef.current?.()); // the caller hung up: stop listening
      await guardConnectedCall(io, call);
    });
  };

  // Call screening: Second Voice answers first, silently on this phone. A scam never
  // rings the elder; anything else rings only after it has been checked.
  const screenIncoming = (c) =>
    run(async (io) => {
      let call;
      try {
        call = await answerWebCall(c, { silent: true });
      } catch {
        deviceApi.endCall(c.id);
        return;
      }
      callRef.current = { ...call, id: c.id };
      const gone = new AbortController();
      call.onEnded(() => {
        gone.abort();
        pickRef.current?.(false);
        guardStopRef.current?.();
      });
      const status = (phase) => deviceApi.guardStatus({ phase, piece: 0, of: 0 });
      setScreening({ from: c.from });
      let res = { decision: 'unclear', verdict: null, claims: '' };
      try {
        // The browser blocked audio (nobody has touched this screen yet): screening would
        // hear silence, so ring straight away rather than guess.
        if (call.audioOk) res = await screenCall({
          say: call.sayToCaller,
          open: (o) => startStream({ ...o, source: call.callerVoice }),
          lang: settings.lang,
          elderName: settings.elderName,
          signal: either(io.signal, gone.signal),
          status,
        });
      } finally {
        setScreening(null);
      }
      if (io.signal.aborted || gone.signal.aborted || res.decision === 'gone') {
        call.hangUp();
        callRef.current = null;
        deviceApi.guardStatus({ phase: 'ended', piece: 0, of: 0 });
        return;
      }
      if (res.decision === 'scam') {
        const [text, l] = busyLine(res.verdict, settings.lang, settings.elderName);
        if (settings.guardSpeaks !== false) await call.sayToCaller(text, l);
        call.hangUp();
        callRef.current = null;
        deviceApi.guardStatus({ phase: 'scam', piece: 1, of: 1, risk: 'scam' });
        await afterBlocked(io, { settings, verdict: res.verdict });
        return;
      }
      // Checked: put the caller on hold and ring the elder.
      const [line, l] = connectLine(res.verdict);
      await call.sayToCaller(line, l);
      status('ringing');
      const picked = await new Promise((resolve) => {
        pickRef.current = (ok) => {
          pickRef.current = null;
          setIncoming((x) => (x?.id === c.id ? null : x));
          resolve(ok);
        };
        setIncoming({ ...c, checked: { kind: res.decision, claims: res.claims }, pick: pickRef.current });
      });
      if (!picked || io.signal.aborted) {
        if (callRef.current) {
          const [text, l2] = busyLine(res.verdict, settings.lang, settings.elderName);
          await call.sayToCaller(text, l2);
        }
        call.hangUp();
        callRef.current = null;
        deviceApi.guardStatus({ phase: 'ended', piece: 0, of: 0 });
        goHome();
        return;
      }
      call.connect();
      await guardConnectedCall(io, call);
    });
  screenCallRef.current = screenIncoming;
  const declineIncoming = () => {
    if (incoming?.pick) return incoming.pick(false); // after screening: "busy, call back later"
    if (incoming) deviceApi.endCall(incoming.id, true);
    setIncoming(null);
  };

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
          onLongPress={presenterPhone() ? () => startCheck(true) : undefined}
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
        <Listening
          lang={lang}
          ui={ui}
          asking={asking}
          onAnswer={onAnswer}
          onHome={goHome}
          choices={choices}
          onChoice={onChoice}
          onDone={() => doneRef.current?.()}
        />
      )}
      {screening && <Screening from={screening.from} />}
      {incoming && <IncomingCall from={incoming.from} checked={incoming.checked} onAnswer={answerIncoming} onDecline={declineIncoming} />}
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
            setTimeout(nextMessage, 300); // messages that arrived during the story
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
      {screen === 'paired' && profile && <SayOnce text={t(profile.elderLang, 'protectedBy', { name: profile.family?.[0]?.name || '' })} lang={profile.elderLang} mode={settings.voiceMode} />}
      {screen === 'paired' && profile && (
        <main className="screen pair">
          <div className="paired-check">✓</div>
          <h1 className="pair-title">{t(profile.elderLang, 'protectedBy', { name: profile.family?.[0]?.name || '' })}</h1>
          <InstallPrompt elderName={profile.elderName} />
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
        <button type="button" className="family-message" onClick={closeMessage}>
          <span className="fm-from">{t(L, 'replyFrom', { name: message.by })}</span>
          <span className={`fm-text ${message.text.length > 120 ? 'long' : ''}`}>{message.text}</span>
          <span className="fm-ok">{t(L, 'home')}</span>
        </button>
      )}
    </div>
  );
}

/** Speaks a line once when it appears (e.g. "connected to your family"). */
function SayOnce({ text, lang, mode }) {
  useEffect(() => {
    speak(text, lang, { mode }).catch(() => {});
  }, [text, lang, mode]);
  return null;
}
