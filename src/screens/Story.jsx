// Story time, like a radio programme: a gentle folk tale read aloud in the
// elder's language, paragraph by paragraph in large text, then a safety tip,
// then the next story starts by itself. One huge pause/play button.
import { useEffect, useRef, useState } from 'react';
import { t } from '../lib/i18n.js';
import { speak, stopSpeaking } from '../lib/tts.js';
import { deviceApi } from '../lib/deviceApi.js';
import { BookIcon, CloseIcon, NextIcon, PauseIcon, PlayIcon } from './icons.jsx';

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

  const stop = () => {
    run.current?.abort();
    run.current = null;
    stopSpeaking();
  };

  async function play(from = idxRef.current, s = storyRef.current) {
    if (!alive.current) return;
    stop();
    const ctl = new AbortController();
    run.current = ctl;
    setPhase('playing');
    const parts = [...s.paragraphs, `${t(s.lang, 'tipLabel')}: ${s.tip}`];
    for (let i = from; i < parts.length; i++) {
      if (ctl.signal.aborted) return;
      idxRef.current = i;
      setIdx(i);
      await speak(parts[i], s.lang, { signal: ctl.signal, mode: voiceMode });
      if (!ctl.signal.aborted) await wait(500, ctl.signal);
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
