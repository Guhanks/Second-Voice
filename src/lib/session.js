// The whole voice flow as one readable async function.
//
//  hear ─▶ (language + verdict) ─▶ speak verdict ─▶ consent ─▶ family alert ─▶ trusted voice
//     │ scam: "already gave a code or an app?" yes ─▶ urgent alert ─▶ golden-hour steps
//     │ fail once: "please tell me once more" (never more than once)
//     └ fail twice / no mic: three yes/no questions ─▶ verdict without a transcript
//
// Hearing has two engines:
//  - main: record the voice ourselves (recorder.js) and send it to Gemini
//    (/api/listen), which transcribes, detects the language from the speech and
//    judges the call in one step. Nobody has to pick a language.
//  - fallback: the browser's own speech recogniser (speech.js) + /api/analyze,
//    used when there is no key, no internet, or the free quota is used up.
//
// `io` is the UI bridge supplied by App.jsx. Audio and transcripts live only in
// memory and are dropped when the session ends.

import { listen, MIN_CONFIDENCE } from './speech.js';
import { detectLanguage, isLang, LANGS } from './languages.js';
import { t } from './i18n.js';
import { parseYesNo } from './yesno.js';
import {
  analyseTranscript,
  applyKeywordFloor,
  cloudSpeechAvailable,
  listenAudio,
  markCloudSpeechDown,
  sendAlert,
} from './api.js';
import { record, recorderSupported, releaseMic } from './recorder.js';
import { loadVoice, playVoice } from './voiceStore.js';
import { addCheck, updateCheck } from './history.js';
import { markAlertSent, markHeard, playReply, waitForReply } from './replies.js';

/** Should this attempt use recorded audio + Gemini? (Re-checked every attempt.) */
async function useCloudSpeech() {
  return recorderSupported() && (await cloudSpeechAvailable());
}

const VERDICT_FIELDS = ['risk', 'scam_type', 'reason', 'summary', 'spoken_reply', 'reply_language', 'model', 'tokens', 'asked', 'rules', 'trace'];
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]));

/**
 * Silence feels like a crash to a worried elder. If the answer takes longer than
 * 6 s (the free AI tier is sometimes busy), say "Still checking, please wait",
 * and again every 10 s after that, so a slow answer is never a long silence.
 */
async function withPatience(io, lang, promise) {
  let done = false;
  let timer;
  const remind = () => {
    if (done || io.signal.aborted) return;
    io.show({ caption: t(lang, 'stillChecking') });
    io.say(t(lang, 'stillChecking'), lang).catch(() => {});
    timer = setTimeout(remind, 10000);
  };
  timer = setTimeout(remind, 6000);
  try {
    return await promise;
  } finally {
    done = true;
    clearTimeout(timer);
  }
}

const NO_MIC = new Set(['unsupported', 'denied', 'network']);
const never = new Promise(() => {});
const sleep = (ms, signal) =>
  new Promise((r) => {
    const done = () => {
      clearTimeout(id);
      signal?.removeEventListener('abort', done);
      r();
    };
    const id = setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
  });

/**
 * @param {object} o
 * @param {object} [o.demoCase] a scripted demo call
 * @param {{transcript: string, lang: string}} [o.heard] words the elder already said (in the
 *   daily check-in): judged straight away, as a real check, without asking again
 */
/**
 * Returns { route } when the elder asked for a shortcut instead of a check
 * ('story', 'call_family', 'listen_call', 'checkin'): App.jsx goes there.
 * `routes`: the shortcuts this phone can take (no family number: no 'call_family').
 */
export async function runSession(io, { settings, demoCase, heard: said, routes = [] }) {
  const { signal } = io;
  let lang = demoCase?.lang && isLang(demoCase.lang) ? demoCase.lang : said?.lang && isLang(said.lang) ? said.lang : settings.lang;
  const say = (text) => io.say(text, lang);

  io.screen('listening');
  if (!said && !io.greetedRecently()) await say(t(lang, 'greet'));
  if (signal.aborted) return;

  // 1. Capture the description ------------------------------------------------
  let transcript = null;
  let heard = null; // the /api/listen result: transcript + language + verdict in one
  let checkStarted = 0;
  // Tech trace (?debug=1): the recording that was judged, and every AI try that failed first.
  const pipeline = { tries: [] };
  if (demoCase) {
    io.show({ mode: 'listen', caption: t(lang, 'listening') });
    const words = demoCase.transcript.split(' ');
    for (let i = 1; i <= words.length && !signal.aborted; i++) {
      io.show({ interim: words.slice(0, i).join(' ') });
      io.activity();
      await sleep(Math.min(180, 3000 / words.length), signal);
    }
    transcript = demoCase.transcript;
  } else if (said) {
    transcript = said.transcript; // judged below, like a description typed by the browser
  } else {
    let failures = 0;
    let nudged = false;
    const onFailure = async () => {
      failures += 1;
      if (failures === 1) {
        await say(t(lang, 'repeat'));
        return 'retry';
      }
      return 'give-up'; // second failure: never ask "please repeat" again
    };
    while (!signal.aborted) {
      io.show({ mode: 'listen', caption: t(lang, 'listening'), interim: '' });

      if (await useCloudSpeech()) {
        // Main engine: our own recording -> Gemini hears it. "I'm done" ends it at once.
        const done = new AbortController();
        io.onDoneSpeaking?.(() => done.abort());
        io.show({ canFinish: true });
        const rec = await record({
          signal,
          done: done.signal,
          silenceMs: 3000,
          maxWaitMs: 20000,
          maxTotalMs: 60000,
          onLevel: io.level,
          onSpeech: io.activity,
        });
        io.show({ canFinish: false });
        io.onDoneSpeaking?.(null);
        if (signal.aborted) return;
        if (rec.status === 'nospeech') {
          if (!nudged) {
            nudged = true;
            await say(t(lang, 'nudge'));
            continue;
          }
          return io.home(); // 40 s of silence: back to the big button, quietly
        }
        if (rec.status === 'denied' || rec.status === 'unsupported') break; // yes/no path, buttons work
        if (rec.status !== 'ok') {
          markCloudSpeechDown(); // recorder broke before hearing anything: switch engines silently
          releaseMic();
          continue;
        }
        io.show({ mode: 'checking', caption: t(lang, 'checking') });
        checkStarted = performance.now();
        const r = await withPatience(io, lang, listenAudio(rec.wav, { mode: 'describe', lang, signal }));
        if (signal.aborted) return;
        const sent = { speechMs: rec.ms, audioBytes: r.audioBytes, roundTripMs: r.roundTripMs };
        if (r.ok && r.body.clarity === 'clear' && r.body.transcript?.trim().length >= 2) {
          heard = r.body;
          Object.assign(pipeline, sent);
          break;
        }
        pipeline.tries.push({ ...sent, error: r.ok ? 'unclear' : r.error, race: r.ok ? r.body.trace?.race : r.race });
        if (!r.ok) {
          markCloudSpeechDown(); // next attempt uses the browser recogniser
          releaseMic();
        }
        if ((await onFailure()) === 'retry') continue;
        break;
      }

      // Fallback engine: the browser's own speech recogniser.
      const r = await listen({
        lang: LANGS[lang].bcp47,
        silenceMs: 3000,
        maxWaitMs: 20000,
        signal,
        onInterim: (text) => io.show({ interim: text }),
        onActivity: io.activity,
      });
      if (signal.aborted) return;

      const usable =
        r.status === 'ok' && r.transcript.length >= 4 && (r.confidence === null || r.confidence >= MIN_CONFIDENCE);
      if (usable) {
        transcript = r.transcript;
        break;
      }
      if (r.status === 'nospeech') {
        if (!nudged) {
          nudged = true;
          await say(t(lang, 'nudge'));
          continue;
        }
        return io.home(); // 40 s of silence: back to the big button, quietly
      }
      if (NO_MIC.has(r.status)) break; // straight to the yes/no path (buttons work without a mic)
      if ((await onFailure()) === 'retry') continue;
      break;
    }
  }
  if (signal.aborted) return;

  // A shortcut the server allowed (it checked nothing in the words could be a scam).
  if (heard && !demoCase && heard.intent && heard.intent !== 'check' && routes.includes(heard.intent))
    return { route: heard.intent, lang: isLang(heard.language) ? heard.language : lang };

  // 2. Verdict ----------------------------------------------------------------
  let verdict;
  if (heard) {
    // Gemini heard the voice: language detected from the speech itself.
    transcript = heard.transcript.trim();
    if (isLang(heard.language)) lang = heard.language;
    verdict = applyKeywordFloor(pick(heard, VERDICT_FIELDS), transcript, lang, 'voice');
    if (isLang(verdict.reply_language)) lang = verdict.reply_language;
  } else if (transcript) {
    lang = detectLanguage(transcript, lang);
    io.show({ mode: 'checking', caption: t(lang, 'checking'), interim: transcript });
    checkStarted = performance.now();
    if (demoCase && !demoCase.live) {
      await sleep(1200, signal);
      verdict = { ...demoCase.verdict, source: 'demo' };
    } else {
      verdict = await withPatience(io, lang, analyseTranscript(transcript, lang, signal));
    }
    // Wrong language detected? Follow the language the user actually spoke.
    if (isLang(verdict.reply_language)) lang = verdict.reply_language;
  } else {
    verdict = await interrogate(io, lang);
  }
  if (signal.aborted || !verdict) return;
  // For "How Second Voice decided": seconds from the end of speaking to the answer.
  if (checkStarted) verdict = { ...verdict, latencyMs: Math.round(performance.now() - checkStarted) };
  if (!demoCase) verdict = { ...verdict, pipeline };

  // Anonymous impact numbers: verdict, language, seconds to answer. Never the words.
  if (!demoCase)
    io.reportCheck?.({
      risk: verdict.risk,
      scamType: verdict.scam_type, // the kind of scam only, for partner trends; never the words
      language: lang,
      source: verdict.source,
      latencyMs: checkStarted ? Math.round(performance.now() - checkStarted) : undefined,
    });
  io.setVerdict(verdict);
  const checkId = addCheck(verdict, { lang, demo: !!demoCase }); // this phone's own history
  io.screen('result');
  io.show({ mode: 'result', caption: '' });
  // While the verdict is being spoken, fetch the next phrases so they play without a gap.
  const name = settings.contactName?.trim() || (demoCase ? 'Priya' : '');
  if (name && verdict.risk !== 'safe') io.prefetch(t(lang, 'askTell', { name }), lang);
  io.prefetch(t(lang, 'done'), lang);
  await say(verdict.spoken_reply);
  if (signal.aborted) return;

  await afterVerdict(io, { settings, verdict, transcript, lang, demoCase, checkId });
}

/**
 * After the verdict has been spoken: on a scam, ask whether a code, PIN or app has
 * already gone to the caller (golden hour); offer to tell the family (only on a
 * clear yes); then the golden-hour steps, or the family's recorded voice for a
 * scam; then "press the button whenever you need me". Shared by the normal check
 * and Call Guard.
 */
export async function afterVerdict(io, { settings, verdict, transcript, lang, demoCase = null, checkId }) {
  const { signal } = io;
  const say = (text) => io.say(text, lang);
  const name = settings.contactName?.trim() || (demoCase ? 'Priya' : '');
  // Call Guard: the call may still be on speaker, so only a tap answers. A caller
  // saying "no, don't tell anyone" must not be able to stop the family alert.
  // Once Second Voice has ended the call itself (protected call), voice is safe again.
  const buttonsOnly = verdict.live === true && verdict.callEnded !== true;

  // 3a. Golden hour: has a code, PIN or app already gone to the caller? ---------
  let atRisk = false;
  if (verdict.risk === 'scam') {
    atRisk = (await askYesNo(io, lang, t(lang, 'askShared'), { buttonsOnly, key: 'shared' })) === 'yes';
    if (signal.aborted) return;
    if (atRisk) {
      io.setVerdict({ ...verdict, atRisk: true }); // for "How Second Voice decided"
      if (checkId) updateCheck(checkId, { atRisk: true });
      // Anonymous, like reportCheck: the kind of scam only, for the partner's count.
      if (!demoCase) io.reportAtRisk?.({ scamType: verdict.scam_type, language: lang, source: verdict.source });
      // Fetch every step now: the last one switches the internet off.
      for (const key of ['gh1', 'gh2', 'gh3', 'ghAlone']) io.prefetch(t(lang, key), lang);
      if (name) io.prefetch(t(lang, 'ghFamily', { name }), lang);
    }
  }

  // 3b. Family alert, only on spoken (or tapped) consent -----------------------
  let heardFamily = false;
  let familyTold = false;
  if (name && verdict.risk !== 'safe') {
    const question = t(lang, atRisk ? 'askTellUrgent' : 'askTell', { name });
    const answer = await askYesNo(io, lang, question, { buttonsOnly, key: 'tell' });
    if (signal.aborted) return;
    if (answer === 'yes') {
      io.setAlert({ status: 'sending' });
      const res = await sendAlert({ settings, verdict, transcript, language: lang, moneyAtRisk: atRisk });
      if (signal.aborted) return;
      const sent = t(lang, 'sent', { name });
      const notSent = t(lang, 'notSent', { name });
      if (res.ok) {
        familyTold = true;
        io.setAlert({ status: 'sent', message: sent });
        if (checkId) updateCheck(checkId, { alerted: true });
        markAlertSent();
        await say(sent);
        // Paired phones get family replies live from the Family app (App.jsx).
        // Unpaired phones using the optional Telegram bot wait here for a voice/text reply.
        // Not when money is at risk: the steps below can't wait a minute.
        if (!demoCase && !io.paired && !atRisk) heardFamily = await awaitFamilyReply(io, settings, lang, name);
      } else if (demoCase && res.error === 'not_configured') {
        familyTold = true;
        io.setAlert({ status: 'demo', text: res.text, message: sent });
        await say(sent);
      } else {
        io.setAlert({ status: 'failed', ...res, message: notSent });
        await say(notSent);
      }
    }
  }
  if (signal.aborted) return;

  // 3c. Golden-hour steps. "With {name}" only when the family really was told;
  // "switch off the internet" last, once the alert has gone and every step is fetched.
  if (atRisk) {
    const told = familyTold ? t(lang, 'ghFamily', { name }) : t(lang, 'ghAlone');
    const steps = [t(lang, 'gh1'), t(lang, 'gh2'), told, t(lang, 'gh3')];
    io.show({ golden: { title: t(lang, 'ghTitle'), steps, lang } });
    for (const step of steps) {
      await say(step);
      if (signal.aborted) return;
    }
  }

  // 4. Trusted Voice ------------------------------------------------------------
  // Recorded by the family in their app (paired phone), or in Setup on this phone.
  const hasVoice = io.hasTrustedVoice ? await io.hasTrustedVoice() : !!(await loadVoice());
  // Skipped when the family already answered live: their fresh voice beats the recording.
  // Skipped when money is at risk: the steps matter more than comfort right now.
  if (!heardFamily && !atRisk && verdict.risk === 'scam' && settings.contactName?.trim() && hasVoice) {
    // After Call Guard the call may still be on speaker: a tap, not the open mic.
    const answer = await askYesNo(io, lang, t(lang, 'askVoice', { name: settings.contactName.trim() }), {
      buttonsOnly,
      key: 'voice',
    });
    if (answer === 'yes' && !signal.aborted) {
      io.show({ playingVoice: true });
      await (io.playTrustedVoice ? io.playTrustedVoice(signal) : playVoice(signal));
      io.show({ playingVoice: false });
    }
  }
  if (signal.aborted) return;

  io.show({ caption: '' });
  await say(t(lang, 'done'));
  io.show({ finished: true });
}

/**
 * After an alert (Telegram channel): wait up to a minute for the family's reply and play it.
 * Pressing "Done" ends the wait (the session is aborted); a reply that arrives
 * later is offered on the home screen instead.
 * @returns {Promise<boolean>} true if a reply was played
 */
async function awaitFamilyReply(io, settings, lang, name) {
  if (!io.telegramOn) return false; // no Telegram bot on the server: nothing to wait for
  io.show({ caption: t(lang, 'waitReply', { name }), waitingReply: true });
  const reply = await waitForReply(settings, { signal: io.signal, timeoutMs: 60000 });
  io.show({ caption: '', waitingReply: false });
  if (!reply || io.signal.aborted) return false;
  await io.say(t(lang, 'replyFrom', { name: reply.from || name }), lang);
  if (io.signal.aborted) return false;
  io.show({ familyReply: reply });
  if (reply.kind === 'voice') {
    io.show({ playingVoice: true });
    await playReply(settings, reply, io.signal);
    io.show({ playingVoice: false });
  } else {
    markHeard(reply.id);
    await io.say(reply.text, detectLanguage(reply.text, lang));
  }
  return true;
}

/**
 * Speak a question and take the first answer from voice OR the big Yes/No buttons.
 * The question is re-asked once if the spoken answer is unclear.
 * buttonsOnly: the mic stays off (Call Guard: the caller may still be on speaker).
 * key: which question is on screen (data-ask), for tests.
 * @returns {Promise<'yes'|'no'|null>}
 */
async function askYesNo(io, lang, question, { buttonsOnly = false, key = '' } = {}) {
  for (let attempt = 0; attempt < 2; attempt++) {
    if (io.signal.aborted) return null;
    io.show({ caption: question, interim: '', ask: key });
    const button = io.waitButton({ tapOnly: buttonsOnly });
    // With the mic off, say so: "Shall I tell Priya? Tap Yes or No."
    await io.say(buttonsOnly ? `${question} ${t(lang, 'tapYesNo')}` : question, lang);
    if (io.signal.aborted) return null;

    const ctl = new AbortController();
    const onAbort = () => ctl.abort();
    io.signal.addEventListener('abort', onAbort);
    const voice = buttonsOnly
      ? never
      : (await useCloudSpeech())
      ? hearYesNoCloud(io, lang, question, ctl.signal)
      : listen({
          lang: LANGS[lang].bcp47,
          silenceMs: 1800,
          maxWaitMs: 15000,
          maxTotalMs: 20000,
          signal: ctl.signal,
          onInterim: (text) => io.show({ interim: text }),
          onActivity: io.activity,
        }).then((r) => {
          if (r.status === 'aborted') return never;
          if (NO_MIC.has(r.status)) return never; // no mic: wait for a button press
          return parseYesNo(r.transcript);
        });
    const timeout = sleep(buttonsOnly ? 40000 : 25000, ctl.signal).then(() => null);

    const answer = await Promise.race([button, voice, timeout]);
    ctl.abort(); // stops the mic and the timeout
    io.signal.removeEventListener('abort', onAbort);
    if (answer) {
      io.clearButton();
      io.show({ caption: '', interim: '', ask: '' });
      return answer;
    }
  }
  io.clearButton();
  io.show({ caption: '', interim: '', ask: '' });
  return null;
}

/**
 * One spoken yes/no answer through the main engine.
 * Resolves 'yes' | 'no' | null (unclear: the question is re-asked), or never
 * (no mic, or aborted: the buttons still answer).
 */
async function hearYesNoCloud(io, lang, question, signal) {
  const rec = await record({ signal, silenceMs: 1500, maxWaitMs: 15000, maxTotalMs: 12000, onLevel: io.level, onSpeech: io.activity });
  if (rec.status === 'aborted' || rec.status === 'denied' || rec.status === 'unsupported') return never;
  if (rec.status !== 'ok') return null;
  const r = await listenAudio(rec.wav, { mode: 'yesno', lang, question, signal });
  if (!r.ok) {
    markCloudSpeechDown(); // the next attempt uses the browser recogniser
    releaseMic();
    return null;
  }
  if (r.body.transcript) io.show({ interim: r.body.transcript });
  return r.body.answer === 'yes' || r.body.answer === 'no' ? r.body.answer : null;
}

/** Fallback when speech recognition failed: three yes/no questions, no transcript needed. */
async function interrogate(io, lang) {
  io.show({ mode: 'question', interim: '' });
  const answers = [];
  for (const key of ['q1', 'q2', 'q3']) {
    answers.push(await askYesNo(io, lang, t(lang, key)));
    if (io.signal.aborted) return null;
  }
  const yes = answers.filter((a) => a === 'yes').length;
  const unanswered = answers.filter((a) => a === null).length;
  const facts = ['asked for money', 'claimed to be police / CBI / customs / bank', 'demanded secrecy'].filter(
    (_, i) => answers[i] === 'yes',
  );
  const summary = facts.length
    ? `Answering yes/no questions, they said the caller ${facts.join(', ')}.`
    : 'They answered no to all three yes/no questions.';
  const base = { scam_type: 'other', summary, reply_language: lang, source: 'fallback' };

  if (yes === 3)
    return { ...base, risk: 'scam', reason: 'Caller asked for money, claimed authority and demanded secrecy.', spoken_reply: t(lang, 'fbScam') };
  if (yes === 0 && unanswered >= 2)
    return {
      ...base,
      risk: 'suspicious',
      reason: 'Could not understand them after several tries; gave safe default advice.',
      summary: 'Second Voice could not understand the description or the yes/no answers.',
      spoken_reply: t(lang, 'unclear'),
    };
  if (yes >= 1)
    return { ...base, risk: 'suspicious', reason: `Some red flags: caller ${facts.join(', ')}.`, spoken_reply: t(lang, 'fbSuspicious') };
  // Never "safe" on missing information: an unanswered question might have been a yes.
  if (unanswered > 0)
    return { ...base, risk: 'suspicious', reason: 'No red flags reported, but not every question was answered.', spoken_reply: t(lang, 'fbSuspicious') };
  return { ...base, risk: 'safe', reason: 'No red flags in the yes/no answers.', spoken_reply: t(lang, 'fbSafe') };
}
