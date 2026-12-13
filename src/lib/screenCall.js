// Call screening: on a protected call, Second Voice answers FIRST, before the
// elder's phone rings (like a personal assistant picking up).
//
//   1. To the caller (fixed words, never AI text): who is answering, that the call
//      is screened for safety (the caller's notice), and "please say your name and
//      why you are calling".
//   2. It listens to the CALLER only (the elder's phone is silent, its mic off) and
//      checks up to two 15-second pieces. Unclear or "suspicious" after the first:
//      one more fixed question.
//   3. Scam: the polite "busy, will call back later, goodbye" and the call ends.
//      The elder's phone never rings. Anything else: "please hold, connecting you",
//      and only then does the elder's phone ring, already checked.
//
// Nothing is recorded: the pieces live in memory for the check, then are gone.

import { t } from './i18n.js';
import { isLang } from './languages.js';
import { applyKeywordFloor, listenAudio } from './api.js';
import { addCheck } from './history.js';
import { afterVerdict } from './session.js';

export const SCREEN = {
  PIECE_MS: 15000, // audio sent per check
  KEEP_MS: 17000,
  WAIT_MS: 12000, // how long the caller gets to answer each question
  HEARD_MS: 4000, // ...or this much speech, then a short pause
  AFTER_MS: 1500,
  ROUNDS: 2,
};

const sleep = (ms, signal) =>
  new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const id = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => (clearTimeout(id), resolve()), { once: true });
  });

/** Say a fixed line to the caller: in the elder's language first, then English. */
async function greet(say, lang, key, vars) {
  await say(t(lang, key, vars), lang);
  if (lang !== 'en') await say(t('en', key, vars), 'en');
}

/**
 * @param o.say      (text, lang) => Promise: speak into the call (resolves when heard)
 * @param o.open     ({keepMs, signal}) => recorder on the CALLER's voice (recorder.js shape)
 * @param o.listen   swappable for tests (api.js listenAudio)
 * @param o.status   (phase) => void: tell the family laptop (no words)
 * @returns {Promise<{decision: 'scam'|'safe'|'careful'|'unclear'|'gone', verdict: object|null, claims: string}>}
 */
export async function screenCall({ say, open, listen = listenAudio, lang, elderName, signal, status = () => {}, timing = SCREEN }) {
  const S = { ...SCREEN, ...timing };
  status('screening');
  await greet(say, lang, 'screenGreeting', { name: elderName || '' });
  if (signal?.aborted) return { decision: 'gone', verdict: null, claims: '' };
  const mic = await open({ keepMs: S.KEEP_MS, signal });
  if (mic.status !== 'ok') return { decision: 'unclear', verdict: null, claims: '' };
  let notes = '';
  let last = null;
  let callerLang = 'en';
  try {
    for (let round = 1; round <= S.ROUNDS && !signal?.aborted; round++) {
      // Give the caller time to answer: up to WAIT_MS, or once they've said enough.
      const t0 = Date.now();
      while (!signal?.aborted && Date.now() - t0 < S.WAIT_MS && mic.heardMs() < S.HEARD_MS) await sleep(250, signal);
      if (mic.heardMs() >= S.HEARD_MS) await sleep(S.AFTER_MS, signal);
      if (signal?.aborted) break;
      const wav = mic.heardMs() > 500 ? mic.window(S.PIECE_MS) : null;
      let v = null;
      if (wav) {
        const r = await listen(wav, { mode: 'callguard', lang, context: notes, signal }).catch(() => null);
        if (r?.ok && r.body.clarity === 'clear') {
          v = { ...r.body, ...applyKeywordFloor(r.body, r.body.transcript || '', lang, 'guard') };
          if (r.body.summary) notes = r.body.summary;
          if (isLang(r.body.caller_language)) callerLang = r.body.caller_language;
          last = v;
        }
      }
      if (v?.risk === 'scam') return { decision: 'scam', verdict: v, claims: v.caller_claims || '' };
      if (v?.risk === 'safe') return { decision: 'safe', verdict: v, claims: v.caller_claims || '' };
      // Suspicious or unclear: one more question, in the caller's language.
      if (round < S.ROUNDS) await say(t(callerLang, 'screenMore'), callerLang);
    }
  } finally {
    mic.stop();
  }
  if (signal?.aborted) return { decision: 'gone', verdict: last, claims: last?.caller_claims || '' };
  return { decision: last ? 'careful' : 'unclear', verdict: last, claims: last?.caller_claims || '' };
}

/** The line the caller hears before being put through (their language). */
export const connectLine = (v) => {
  const l = isLang(v?.caller_language) ? v.caller_language : 'en';
  return [t(l, 'screenConnect'), l];
};
/** The polite "busy, you'll get a call back later, goodbye" (their language): fixed words. */
export const busyLine = (v, fallback, name) => {
  const l = isLang(v?.caller_language) ? v.caller_language : fallback;
  return [t(l, 'screenBusy', { name: name || '' }), l];
};

/** Aborts when either signal does. */
export function either(a, b) {
  const ctl = new AbortController();
  const fire = () => ctl.abort();
  if (a.aborted || b.aborted) fire();
  a.addEventListener('abort', fire, { once: true });
  b.addEventListener('abort', fire, { once: true });
  return ctl.signal;
}

/**
 * A scam was stopped before the elder's phone rang. Tell them calmly (they did
 * nothing wrong and nothing is needed), keep it in History, then the usual
 * "shall I tell your family?" (their choice) and the result screen.
 */
export async function afterBlocked(io, { settings, verdict: v }) {
  const lang = isLang(v.reply_language) ? v.reply_language : settings.lang;
  const verdict = {
    risk: 'scam',
    scam_type: v.scam_type,
    reason: v.reason,
    summary: `Blocked before it rang${v.caller_claims ? ` (caller: ${v.caller_claims})` : ''}. ${v.summary || ''}`.trim(),
    spoken_reply: v.spoken_reply,
    reply_language: lang,
    source: 'guard',
    live: true,
    callEnded: true, // blocked before it rang: the caller is gone, so voice answers are safe
    model: v.model,
    tokens: v.tokens,
    rules: v.rules,
    trace: v.trace,
    kw: v.kw,
    pipeline: { windows: 1, tries: [] },
  };
  io.reportCheck?.({ risk: 'scam', scamType: verdict.scam_type, language: lang, source: 'guard' });
  io.setVerdict(verdict);
  const checkId = addCheck(verdict, { lang });
  io.screen('result');
  io.show({ mode: 'result', caption: '' });
  await io.say(`${t(lang, 'guardEndedForYou')} ${v.spoken_reply || ''}`.trim(), lang);
  if (io.signal.aborted) return;
  await afterVerdict(io, { settings, verdict, transcript: '', lang, checkId });
}
