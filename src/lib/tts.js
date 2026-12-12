// Speech output. The user may not be able to read, so silence is a failure.
//
//   mode 'auto'  (default): the phone's own voice if it has one for the language
//                (instant, works offline); otherwise natural speech from /api/tts.
//   mode 'cloud': always the natural /api/tts voice (warmer), phone voice as backup.
import { LANGS } from './languages.js';

const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;

let voicesPromise = null;
function getVoices() {
  if (!synth) return Promise.resolve([]);
  if (!voicesPromise) {
    voicesPromise = new Promise((resolve) => {
      const now = synth.getVoices();
      if (now.length) return resolve(now);
      const done = () => resolve(synth.getVoices());
      synth.addEventListener?.('voiceschanged', done, { once: true });
      setTimeout(done, 1500);
    }).then((voices) => {
      // Android often loads voices late: never remember an empty list.
      if (!voices.length) voicesPromise = null;
      return voices;
    });
  }
  return voicesPromise;
}

// Every stopSpeaking() starts a new "generation"; anything belonging to an older
// generation (a still-loading online phrase, the next sentence) must not play.
let generation = 0;
let finishCurrent = null; // resolves whatever playback is in progress

const norm = (l) => (l || '').replace('_', '-').toLowerCase();

function pickVoice(voices, bcp47) {
  const want = norm(bcp47);
  const base = want.split('-')[0];
  const exact = voices.filter((v) => norm(v.lang) === want);
  const sameLang = voices.filter((v) => norm(v.lang).split('-')[0] === base);
  const pool = exact.length ? exact : sameLang;
  // Network voices (e.g. "Google தமிழ்") are usually far clearer than local ones.
  return pool.find((v) => !v.localService) || pool[0] || null;
}

export async function hasVoiceFor(code) {
  const voices = await getVoices();
  return !!pickVoice(voices, LANGS[code]?.bcp47 || code);
}

// ---------- Natural voice from the server -------------------------------------

const cloudCache = new Map(); // "lang|text" -> Promise<objectURL | null>
let currentAudio = null;

function fetchCloud(text, code) {
  const key = `${code}|${text}`;
  if (!cloudCache.has(key)) {
    const p = fetch('/api/tts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, lang: code }),
      // Don't leave the elder in silence: after 9 s give up and use the phone voice.
      signal: AbortSignal.timeout(9000),
    })
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => (b && b.size > 100 ? URL.createObjectURL(b) : null))
      .catch(() => null)
      .then((url) => {
        if (!url) cloudCache.delete(key); // allow a retry later
        return url;
      });
    cloudCache.set(key, p);
  }
  return cloudCache.get(key);
}

async function playCloud(text, code, signal, gen) {
  const url = await fetchCloud(text, code);
  if (!url || signal?.aborted || gen !== generation) return false;
  const audio = new Audio(url);
  currentAudio = audio;
  try {
    await audio.play();
  } catch {
    if (currentAudio === audio) currentAudio = null;
    return false; // autoplay blocked before the first tap
  }
  await new Promise((resolve) => {
    let timer;
    const finish = () => {
      clearTimeout(timer);
      audio.pause();
      signal?.removeEventListener('abort', finish);
      if (finishCurrent === finish) finishCurrent = null;
      resolve();
    };
    finishCurrent = finish; // stopSpeaking() ends playback AND releases the waiter
    audio.onended = finish;
    audio.onerror = finish;
    signal?.addEventListener('abort', finish, { once: true });
    timer = setTimeout(finish, 60000);
  });
  if (currentAudio === audio) currentAudio = null;
  return true;
}

/** Start fetching a phrase we are about to say, so it plays without a gap. */
export async function prefetchSpeech(text, code, mode = 'auto') {
  if (!text) return;
  if (mode === 'cloud' || !(await hasVoiceFor(code))) fetchCloud(text, code);
}

/** Forget cached audio (it can contain the verdict); called when a session ends. */
export function clearSpeechCache() {
  for (const p of cloudCache.values()) p.then((url) => url && URL.revokeObjectURL(url));
  cloudCache.clear();
}

// ---------- Phone voice ---------------------------------------------------------

// Split into sentences: Chrome cuts off long utterances, and short chunks
// let us stop promptly when the user leaves.
function sentences(text) {
  return (text.match(/[^.!?।॥؟\n]+[.!?।॥؟]*/gu) || [text]).map((s) => s.trim()).filter(Boolean);
}

const keepAlive = new Set(); // Chrome may drop onend for garbage-collected utterances

async function playLocal(text, bcp47, voice, rate, signal, gen) {
  let started = false;
  for (const chunk of sentences(text)) {
    if (signal?.aborted || gen !== generation) break; // stopped: don't start the next sentence
    await new Promise((resolve) => {
      const u = new SpeechSynthesisUtterance(chunk);
      u.lang = bcp47;
      if (voice) u.voice = voice;
      u.rate = rate;
      keepAlive.add(u);
      let timer;
      const finish = () => {
        clearTimeout(timer);
        keepAlive.delete(u);
        signal?.removeEventListener('abort', onAbort);
        resolve();
      };
      const onAbort = () => {
        stopSpeaking();
        finish();
      };
      u.onstart = () => {
        started = true;
      };
      u.onend = finish;
      u.onerror = finish;
      signal?.addEventListener('abort', onAbort);
      // Safety net: never hang the flow if the engine goes silent.
      timer = setTimeout(finish, 2500 + chunk.length * 160);
      synth.speak(u);
    });
  }
  return started;
}

export function stopSpeaking() {
  generation += 1;
  try {
    synth?.cancel();
  } catch {
    /* ignore */
  }
  if (currentAudio) {
    currentAudio.pause();
    currentAudio = null;
  }
  finishCurrent?.();
}

/**
 * Speak text in a language code from LANGS. Resolves true if audio actually
 * played (it will not before the first user gesture on most browsers).
 */
export async function speak(text, code, { rate = 0.85, signal, mode = 'auto' } = {}) {
  if (!text) return false;
  const bcp47 = LANGS[code]?.bcp47 || code;
  const voices = await getVoices();
  if (signal?.aborted) return false; // cancelled meanwhile: don't cut off whatever plays now
  const voice = pickVoice(voices, bcp47);
  stopSpeaking();
  const gen = generation;

  let cloudTried = false;
  if (mode === 'cloud' || !voice) {
    cloudTried = true;
    if (await playCloud(text, code, signal, gen)) return true;
    if (signal?.aborted || gen !== generation) return false;
  }
  if (!synth) return false;
  // Phone voice: the right one if installed. If the voice list is empty (some
  // Android builds report nothing), or the online voice failed, still try with
  // just the language tag: the engine may speak it, and silence is worse.
  if (voice || voices.length === 0 || cloudTried) return playLocal(text, bcp47, voice, rate, signal, gen);
  return false;
}
