// Story time, like a radio programme: a true-to-life story about a phone scam,
// told in the elder's language, in large text paragraph by paragraph, then the
// sign to remember, then the next story starts by itself. One huge pause/play button.
//
// The voice: the whole story as one recording, made once on the server (a
// storyteller and a second voice for the scam caller, like a radio play), so it
// flows like a person telling it. The text on screen follows along. If that
// recording isn't ready in time, each paragraph is voiced on its own instead.
import { useEffect, useRef, useState } from 'react';
import { t } from '../lib/i18n.js';
import { clearSpeechCache, prefetchSpeech, speak, stopSpeaking } from '../lib/tts.js';
import { deviceApi } from '../lib/deviceApi.js';
import { BookIcon, CloseIcon, NextIcon, PauseIcon, PlayIcon } from './icons.jsx';

// A paragraph of story audio takes longer to make than a short phrase.
const VOICE = { style: 'story', timeoutMs: 25000 };
// The first time a story is told, its recording is being made: wait this long for it.
const RECORDING_WAIT_MS = 45000;
const GAP_CHARS = 40; // a pause between paragraphs, counted as this much text when following along
const BREATH_MS = 350; // between paragraphs: a breath, not a stop
const BEFORE_TIP_MS = 1200; // a longer pause before the sign to remember

const wait = (ms, signal) =>
  new Promise((r) => {
    const id = setTimeout(r, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(id);
      r();
    });
  });

export default function Story({ lang, voiceMode, onHome }) {
  const [story, setStory] = useState(null);
  const [idx, setIdx] = useState(0); // paragraph; paragraphs.length = the tip
  const [phase, setPhase] = useState('loading'); // loading | playing | paused | error
  const run = useRef(null);
  const storyRef = useRef(null);
  const idxRef = useRef(0);
  const alive = useRef(true); // false once the screen has closed: a late story must not start playing
  const recording = useRef(null); // { id, audio, url } for the story on screen, if its recording came

  const stop = () => {
    run.current?.abort();
    run.current = null;
    recording.current?.audio.pause();
    stopSpeaking();
  };

  const dropRecording = () => {
    const r = recording.current;
    recording.current = null;
    if (r) {
      r.audio.pause();
      r.audio.removeAttribute('src');
      URL.revokeObjectURL(r.url);
    }
  };

  /** The whole story as one recording, or null (older story, too slow, offline). */
  async function fetchRecording(s) {
    if (!s.audio) return null;
    try {
      const res = await fetch(`/api/stories/audio?id=${encodeURIComponent(s.id)}`, { signal: AbortSignal.timeout(RECORDING_WAIT_MS) });
      const blob = res.ok ? await res.blob() : null;
      if (!blob || blob.size < 1000) return null;
      const url = URL.createObjectURL(blob);
      return { id: s.id, url, audio: new Audio(url) };
    } catch {
      return null;
    }
  }

  // Which paragraph is being heard, from how far into the recording we are
  // (paragraphs take time in proportion to their length, near enough).
  function paragraphAt(s, fraction) {
    const lens = [...s.paragraphs, s.tip].map((p, i) => p.length + (i ? GAP_CHARS : 0));
    const total = lens.reduce((a, b) => a + b, 0);
    let pos = fraction * total;
    for (let i = 0; i < lens.length; i++) if ((pos -= lens[i]) < 0) return i;
    return lens.length - 1;
  }

  async function playRecording(s) {
    stop();
    const ctl = new AbortController();
    run.current = ctl;
    const { audio } = recording.current;
    audio.ontimeupdate = () => {
      if (!audio.duration) return;
      const i = paragraphAt(s, audio.currentTime / audio.duration);
      if (i !== idxRef.current) {
        idxRef.current = i;
        setIdx(i);
      }
    };
    audio.onended = async () => {
      await wait(2500, ctl.signal); // a short pause between stories, like radio
      if (!ctl.signal.aborted) next();
    };
    try {
      await audio.play();
      setPhase('playing');
      return true;
    } catch {
      return false; // can't play it here: voice it paragraph by paragraph instead
    }
  }

  async function play(from = idxRef.current, s = storyRef.current) {
    if (!alive.current) return;
    if (recording.current?.id === s.id) {
      if (await playRecording(s)) return;
      dropRecording();
    }
    stop();
    const ctl = new AbortController();
    run.current = ctl;
    setPhase('playing');
    // The tip is spoken as it is: its label is only on screen (said aloud it sounds like an announcement).
    const parts = [...s.paragraphs, s.tip];
    for (let i = from; i < parts.length; i++) {
      if (ctl.signal.aborted) return;
      idxRef.current = i;
      setIdx(i);
      if (parts[i + 1]) prefetchSpeech(parts[i + 1], s.lang, 'cloud', VOICE); // ready before this one ends
      await speak(parts[i], s.lang, { signal: ctl.signal, mode: 'cloud', ...VOICE });
      if (!ctl.signal.aborted) await wait(i + 2 === parts.length ? BEFORE_TIP_MS : BREATH_MS, ctl.signal);
    }
    if (ctl.signal.aborted) return;
    await wait(2500, ctl.signal); // a short pause between stories, like radio
    if (!ctl.signal.aborted) next();
  }

  async function next() {
    stop();
    setPhase('loading');
    try {
      const s = await deviceApi.nextStory(lang, storyRef.current?.id);
      if (!alive.current) return; // closed while the story was being written
      dropRecording();
      const rec = await fetchRecording(s);
      if (!alive.current) {
        if (rec) URL.revokeObjectURL(rec.url);
        return;
      }
      recording.current = rec;
      // No recording: have the first paragraph's voice ready before it starts, so it
      // opens in the storytelling voice rather than the phone's backup voice.
      if (!rec) await prefetchSpeech(s.paragraphs[0], s.lang, 'cloud', VOICE);
      if (!alive.current) return;
      storyRef.current = s;
      idxRef.current = 0;
      setStory(s);
      setIdx(0);
      play(0, s);
    } catch {
      if (!alive.current) return;
      setPhase('error');
      speak(t(lang, 'storyOffline'), lang, { mode: voiceMode });
    }
  }

  useEffect(() => {
    alive.current = true;
    next();
    return () => {
      alive.current = false;
      stop();
      dropRecording();
      clearSpeechCache(); // story audio is large: don't keep it after the screen closes
    };
  }, []);

  const parts = story ? [...story.paragraphs] : [];
  const onTip = story && idx >= parts.length;

  return (
    <main className="screen story">
      <button
        type="button"
        className="corner-btn"
        onClick={() => {
          stop();
          onHome();
        }}
        aria-label="Back"
      >
        <CloseIcon />
      </button>

      {phase === 'loading' && (
        <div className="story-loading">
          <BookIcon className="story-book" />
          <p className="caption">{t(lang, 'storyLoading')}</p>
        </div>
      )}

      {phase === 'error' && <p className="caption">{t(lang, 'storyOffline')}</p>}

      {story && phase !== 'loading' && phase !== 'error' && (
        <>
          <p className="story-kicker">
            <BookIcon className="icon" /> {t(lang, 'storiesTile')}
          </p>
          <h1 className="story-title">{story.title}</h1>
          <div className="story-progress" aria-hidden="true">
            {[...parts, 'tip'].map((_, i) => (
              <span key={i} className={i < idx ? 'done' : i === idx ? 'now' : ''} />
            ))}
          </div>
          <section className={`card story-card ${onTip ? 'tip' : ''}`} aria-live="polite">
            {onTip ? (
              <>
                <p className="tip-label">{t(story.lang, 'tipLabel')}</p>
                <p className="story-text">{story.tip}</p>
              </>
            ) : (
              <p className="story-text">{parts[idx]}</p>
            )}
          </section>

          <div className="story-controls">
            <button
              type="button"
              className="story-play"
              onClick={() => (phase === 'playing' ? (stop(), setPhase('paused')) : play())}
              aria-label={phase === 'playing' ? 'Pause' : 'Play'}
            >
              {phase === 'playing' ? <PauseIcon /> : <PlayIcon />}
            </button>
            <button type="button" className="story-next" onClick={next}>
              <NextIcon className="icon" /> {t(lang, 'storyNext')}
            </button>
          </div>
        </>
      )}
    </main>
  );
}
