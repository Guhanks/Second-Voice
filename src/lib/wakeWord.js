// "Hey Saathi": listen in the background for the assistant's name, like "Hey Google".
// Uses the browser's own speech recogniser (Chrome), which only ever hears the
// words; nothing is sent to our server until the name is said and recording starts.
// Chrome ends a listening session every so often, so it restarts quietly.
import { ASSISTANT } from '../../ai/assistant.js';

const getSR = () => (typeof window === 'undefined' ? null : window.SpeechRecognition || window.webkitSpeechRecognition);
export const wakeSupported = () => !!getSR();

const squash = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Was the name said? Matches whole words only ("Sathish" is not "Sathi"). */
export function heardWakeWord(text, words = ASSISTANT.wakeWords) {
  const said = ` ${squash(text)} `;
  return words.some((w) => said.includes(` ${squash(w)} `));
}

/**
 * "Saathi over" (or "Saathi bas", "Saathi mudinjathu"… in any of the 13 languages):
 * the name, then a "done" word within the next three words. The name alone, or
 * "over" alone ("my number is over there"), doesn't count.
 */
export function heardStopPhrase(text, a = ASSISTANT) {
  const words = squash(text).split(' ');
  const names = a.wakeWords.map((w) => squash(w).split(' '));
  const stops = a.stopWords.map((w) => squash(w).split(' '));
  const at = (list, i) => list.find((p) => p.every((w, k) => words[i + k] === w));
  for (let i = 0; i < words.length; i++) {
    const name = at(names, i);
    if (!name) continue;
    for (let j = i + name.length; j <= i + name.length + 2 && j < words.length; j++) if (at(stops, j)) return true;
  }
  return false;
}

/**
 * Listen until the name is said (or, with match = heardStopPhrase, "Saathi over"),
 * then call onWake() once and stop.
 * onState: 'listening' | 'denied' | 'off'. Returns stop().
 */
export function listenForWakeWord({ lang = 'en-IN', onWake, onState = () => {}, match = heardWakeWord } = {}) {
  const SR = getSR();
  if (!SR) {
    onState('off');
    return () => {};
  }
  let stopped = false;
  let rec = null;
  let failures = 0;
  let timer = null;

  const begin = () => {
    if (stopped) return;
    rec = new SR();
    rec.lang = lang;
    rec.continuous = true;
    rec.interimResults = true; // react while the name is still being said
    rec.maxAlternatives = 3;
    rec.onstart = () => onState('listening');
    rec.onresult = (e) => {
      failures = 0;
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const alts = [...e.results[i]].map((a) => a.transcript);
        if (alts.some((t) => match(t))) {
          onWake?.(); // first, so a listener knows why it stopped
          stop();
          return;
        }
      }
    };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        stopped = true;
        onState('denied');
      } else if (e.error === 'audio-capture') {
        stopped = true; // the mic is busy (some phones can't recognise while recording)
        onState('off');
      } else if (e.error !== 'no-speech' && e.error !== 'aborted') failures++;
    };
    rec.onend = () => {
      if (stopped) return;
      if (failures >= 5) {
        stopped = true;
        onState('off'); // offline or the service is refusing: the mic button still works
        return;
      }
      timer = setTimeout(begin, failures ? 1000 * failures : 250);
    };
    try {
      rec.start();
    } catch {
      timer = setTimeout(begin, 1000);
    }
  };

  function stop() {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    try {
      rec?.abort();
    } catch {
      /* already ended */
    }
    onState('off');
  }

  begin();
  return stop;
}

/** A short two-note chime: "I'm listening". */
export function chime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const now = ctx.currentTime;
    [660, 880].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, now + i * 0.12);
      g.gain.exponentialRampToValueAtTime(0.18, now + i * 0.12 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.12 + 0.11);
      o.connect(g).connect(ctx.destination);
      o.start(now + i * 0.12);
      o.stop(now + i * 0.12 + 0.12);
    });
    setTimeout(() => ctx.close(), 500);
  } catch {
    /* no audio: the screen still shows "Listening…" */
  }
}
