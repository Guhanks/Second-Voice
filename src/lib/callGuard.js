// Call Guard: "Listen to my call". The elder puts a live call on speakerphone and
// taps the tile. While this screen is open the phone hears both sides, checks the
// last few seconds every ~8 s, and on a clear scam:
//   1. buzzes and turns red,
//   2. speaks to the CALLER in the caller's own language (a fixed, pre-written
//      line, never AI text: a scammer can't talk the app into saying anything),
//   3. tells the elder, in theirs, to end the call,
//   4. then the usual consent → family alert → family voice (session.js).
//
// Privacy, by design (not by promise):
//   - listening starts only on the elder's tap (or answering a protected call) and
//     stops on Stop, Done, a scam verdict, MAX_SNIPPETS, or MAX_MS;
//   - the phone holds only the last few seconds of audio, in memory, never on disk;
//   - each check sends ONE piece (SNIPPET_MS, 15 s), then it is gone; at most
//     MAX_SNIPPETS pieces (~2 min) per call, then listening stops;
//   - context between snippets is a one-line AI summary ("caller says he is CBI"),
//     not audio and not the words;
//   - on a protected call only the CALLER's voice is sent: the elder's voice never
//     leaves the phone;
//   - nothing is stored on the server; the family gets a one-line summary only.

import { t } from './i18n.js';
import { isLang } from './languages.js';
import { applyKeywordFloor, listenAudio } from './api.js';
import { releaseMic, startStream } from './recorder.js';
import { addCheck } from './history.js';
import { afterVerdict } from './session.js';

export const GUARD = {
  SNIPPET_MS: 15000, // audio sent per check: one 15-second piece
  KEEP_MS: 17000, // audio the phone holds in memory at any moment
  FIRST_MS: 5000, // first check after 5 s, then
  EVERY_MS: 10000, // 10 s after each answer (one check at a time; slow answers are hedged on the server)
  MIN_HEARD_MS: 1500, // skip a check if nobody spoke since the last one
  MAX_SNIPPETS: 8, // at most 8 pieces (~2 min) are ever checked, however long the call
  MAX_MS: 3 * 60 * 1000, // stop listening after 3 minutes
  BLOCKED_MS: 5000, // pure digital silence this long: the phone is blocking the mic
  MAX_FAILURES: 3,
};

const sleep = (ms, signal) =>
  new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(id);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const id = setTimeout(done, ms);
    signal.addEventListener('abort', done, { once: true });
  });

/** Aborts when either signal does (AbortSignal.any is not in every browser yet). */
function either(a, b) {
  const ctl = new AbortController();
  const fire = () => ctl.abort();
  if (a.aborted || b.aborted) fire();
  a.addEventListener('abort', fire, { once: true });
  b.addEventListener('abort', fire, { once: true });
  return ctl.signal;
}

const vibrate = (pattern) => {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* not supported */
  }
};

/**
 * @param io  the UI bridge from App.jsx (plus io.onGuardStop(fn): the Stop button)
 * @param {{settings: object, listen?: typeof listenAudio, stream?: typeof startStream, timing?: Partial<typeof GUARD>}} opts
 *        `listen`, `stream` and `timing` are swappable for tests.
 */
export async function runCallGuard(io, { settings, listen = listenAudio, stream: open = startStream, timing = GUARD }) {
  const G = { ...GUARD, ...timing };
  const { signal } = io;
  const lang = settings.lang;
  const stopCtl = new AbortController();
  io.onGuardStop?.(() => stopCtl.abort());
  const until = either(signal, stopCtl.signal);
  const show = (patch) => io.show({ mode: 'guard', guard: { ...guardState, ...patch } });
  let guardState = { phase: 'starting', elapsed: 0, risk: null, claims: '', wants: '', checks: 0 };
  const update = (patch) => {
    guardState = { ...guardState, ...patch };
    show({});
  };

  io.screen('guard');
  update({ phase: 'starting', protectedCall: Boolean(io.toCaller) });
  // A protected call (the call runs through Second Voice): listen silently from the
  // first second. On speakerphone, say so: it also tells the caller someone is listening.
  if (!io.toCaller) await io.say(t(lang, 'guardStart'), lang);
  if (signal.aborted) return;
  if (until.aborted) return io.home(); // Stop pressed during the intro: nothing was heard

  const mic = await open({ signal: until, onLevel: io.level, keepMs: G.KEEP_MS });
  if (mic.status !== 'ok') {
    if (signal.aborted) return;
    if (until.aborted) return io.home(); // Stop pressed while the mic permission was being asked
    update({ phase: 'nomic' });
    await io.say(t(lang, 'guardNoMic'), lang);
    io.show({ finished: true });
    return;
  }

  // A protected call: the family laptop sees it live (status only, never words).
  const tell = (st) => io.guardStatus?.({ ...st, of: G.MAX_SNIPPETS, sec: Math.round(G.SNIPPET_MS / 1000) });
  update({ phase: 'listening', maxPieces: G.MAX_SNIPPETS, pieceSec: Math.round(G.SNIPPET_MS / 1000) });
  tell({ phase: 'listening', piece: 0 });
  const ticker = setInterval(() => update({ elapsed: Math.round(mic.elapsedMs() / 1000) }), 1000);
  let last = null; // the latest clear verdict
  let notes = ''; // the AI's running summary of the call so far (memory only)
  let failures = 0;
  let blocked = false;
  let firstAt = 0;
  let wait = G.FIRST_MS;
  try {
    while (!until.aborted && mic.elapsedMs() < G.MAX_MS && guardState.checks < G.MAX_SNIPPETS) {
      await sleep(wait, until);
      wait = G.EVERY_MS;
      if (until.aborted) break;
      if (!io.toCaller && mic.silentMs() >= G.BLOCKED_MS) {
        blocked = true; // the OS gives us zeros during the call: say so honestly
        break;
      }
      if (mic.heardMs() < G.MIN_HEARD_MS) continue;
      const wav = mic.window(G.SNIPPET_MS);
      if (!wav) continue;
      update({ busy: true, piece: guardState.checks + 1 });
      tell({ phase: 'checking', piece: guardState.checks + 1 });
      const t0 = performance.now();
      let r;
      try {
        r = await listen(wav, { mode: 'callguard', lang, context: notes, signal: until });
      } catch {
        break; // aborted (Stop, Done, or leaving the screen)
      }
      update({ busy: false, checks: guardState.checks + 1 });
      if (!r.ok) {
        if (++failures >= G.MAX_FAILURES) break;
        continue;
      }
      failures = 0;
      const v = r.body;
      if (v.clarity !== 'clear') continue;
      if (!firstAt) firstAt = t0;
      const floored = applyKeywordFloor(v, v.transcript || '', lang, 'guard');
      last = { ...v, ...floored, latencyMs: Math.round(performance.now() - t0) };
      if (v.summary) notes = v.summary;
      update({ risk: last.risk, claims: v.caller_claims || '', wants: v.caller_wants || '' });
      if (last.risk === 'scam') break;
    }
  } finally {
    clearInterval(ticker);
    mic.stop();
    releaseMic();
    io.level(0);
  }
  if (signal.aborted) return;

  if (blocked && !last) {
    update({ phase: 'blocked' });
    await io.say(t(lang, 'guardBlocked'), lang);
    io.show({ finished: true });
    return;
  }
  if (!last) tell({ phase: 'ended', piece: guardState.checks });
  if (!last && stopCtl.signal.aborted) return io.home(); // stopped before anything was judged
  if (!last) {
    update({ phase: 'nothing' });
    await io.say(t(lang, failures >= G.MAX_FAILURES ? 'unclear' : 'guardNothing'), lang);
    io.show({ finished: true });
    return;
  }

  tell({ phase: last.risk === 'scam' ? 'scam' : 'ended', piece: guardState.checks, risk: last.risk });
  const verdict = {
    risk: last.risk,
    scam_type: last.scam_type,
    reason: last.reason,
    // The family gets the summary, never the words of the call.
    summary: `Heard live during the call${last.caller_claims ? ` (caller: ${last.caller_claims})` : ''}. ${last.summary || ''}`.trim(),
    spoken_reply: last.spoken_reply,
    reply_language: last.reply_language,
    source: 'guard',
    live: true,
    // A protected call that Second Voice ends itself (scam + goodbye, below): voice answers are safe after.
    callEnded: Boolean(io.toCaller) && last.risk === 'scam' && settings.guardSpeaks !== false,
    model: last.model,
    tokens: last.tokens,
    asked: last.asked,
    rules: last.rules,
    latencyMs: last.latencyMs,
    // Tech trace (?debug=1): the window that decided it, and how many were judged.
    trace: last.trace,
    kw: last.kw,
    pipeline: { windows: guardState.checks, tries: [] },
  };
  const replyLang = isLang(last.reply_language) ? last.reply_language : lang;
  io.reportCheck?.({
    risk: verdict.risk,
    scamType: verdict.scam_type,
    language: replyLang,
    source: 'guard',
    latencyMs: last.latencyMs,
  });
  io.setVerdict(verdict);
  const checkId = addCheck(verdict, { lang: replyLang });

  if (verdict.risk === 'scam') {
    vibrate([500, 200, 500, 200, 900]);
    io.onScam?.(); // a protected call: the caller stops hearing the elder's side
    update({ phase: 'scam' });
    // 1. To the caller, in their language. Fixed words, not AI text.
    const callerLang = isLang(last.caller_language) ? last.caller_language : replyLang;
    if (settings.guardSpeaks !== false) {
      update({ phase: 'scam', speakingTo: 'caller' });
      // Through the call itself when it runs through Second Voice; else out loud in the room.
      if (io.toCaller) {
        await io.toCaller(t(callerLang, 'guardToCaller'), callerLang); // says goodbye, then hangs up
        update({ phase: 'scam', callEnded: true });
      }
      else await io.say(t(callerLang, 'guardToCaller'), callerLang);
      if (signal.aborted) return;
    }
    // 2. To the elder: what it is, and end the call.
    update({ phase: 'scam', speakingTo: 'elder' });
    await io.say(`${last.spoken_reply} ${t(replyLang, 'guardHangUp')}`, replyLang);
    if (signal.aborted) return;
    update({ phase: 'scam', speakingTo: null });
  } else {
    update({ phase: last.risk === 'safe' ? 'safe' : 'careful' });
    const line = last.risk === 'safe' ? t(replyLang, 'guardSafe') : `${last.spoken_reply} ${t(replyLang, 'guardCareful')}`;
    await io.say(line, replyLang);
    if (signal.aborted) return;
  }

  // 3. The same consent and family steps as every check. The result screen shows the verdict.
  io.screen('result');
  io.show({ mode: 'result', caption: '' });
  await afterVerdict(io, { settings, verdict, transcript: '', lang: replyLang, checkId });
}
