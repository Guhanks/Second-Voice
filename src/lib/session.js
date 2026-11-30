// The whole voice flow as one readable async function.
//
//  listen ─▶ detect language ─▶ analyse ─▶ speak verdict ─▶ consent ─▶ family alert ─▶ trusted voice
//     │ fail once: "please tell me once more" (never more than once)
//     └ fail twice / no mic: three yes/no questions ─▶ verdict without a transcript
//
// `io` is the UI bridge supplied by App.jsx. Transcripts live only in this
// function's memory and in React state, and are dropped when the session ends.

import { listen, MIN_CONFIDENCE } from './speech.js';
import { detectLanguage, isLang, LANGS } from './languages.js';
import { t } from './i18n.js';
import { parseYesNo } from './yesno.js';
import { analyseTranscript, sendAlert } from './api.js';
import { loadVoice, playVoice } from './voiceStore.js';
import { addCheck, updateCheck } from './history.js';
import { markAlertSent, markHeard, playReply, waitForReply } from './replies.js';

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

export async function runSession(io, { settings, demoCase }) {
  const { signal } = io;
  let lang = demoCase?.lang && isLang(demoCase.lang) ? demoCase.lang : settings.lang;
  const say = (text) => io.say(text, lang);

  io.screen('listening');
  if (!io.greetedRecently()) await say(t(lang, 'greet'));
  if (signal.aborted) return;

  // 1. Capture the description ------------------------------------------------
  let transcript = null;
  if (demoCase) {
    io.show({ mode: 'listen', caption: t(lang, 'listening') });
    const words = demoCase.transcript.split(' ');
    for (let i = 1; i <= words.length && !signal.aborted; i++) {
      io.show({ interim: words.slice(0, i).join(' ') });
      io.activity();
      await sleep(Math.min(180, 3000 / words.length), signal);
    }
    transcript = demoCase.transcript;
  } else {
    let failures = 0;
    let nudged = false;
    while (!signal.aborted) {
      io.show({ mode: 'listen', caption: t(lang, 'listening'), interim: '' });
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
      failures += 1;
      if (failures === 1) {
        await say(t(lang, 'repeat'));
        continue;
      }
      break; // second failure: never ask "please repeat" again
    }
  }
  if (signal.aborted) return;

  // 2. Verdict ----------------------------------------------------------------
  let verdict;
  if (transcript) {
    lang = detectLanguage(transcript, lang);
    io.show({ mode: 'checking', caption: t(lang, 'checking'), interim: transcript });
    if (demoCase && !demoCase.live) {
      await sleep(1200, signal);
      verdict = { ...demoCase.verdict, source: 'demo' };
    } else {
      verdict = await analyseTranscript(transcript, lang, signal);
    }
    // Wrong language detected? Follow the language the user actually spoke.
    if (isLang(verdict.reply_language)) lang = verdict.reply_language;
  } else {
    verdict = await interrogate(io, lang);
  }
  if (signal.aborted || !verdict) return;

  io.setVerdict(verdict);
  const checkId = addCheck(verdict, { lang, demo: !!demoCase });
  io.screen('result');
  io.show({ mode: 'result', caption: '' });
  // While the verdict is being spoken, fetch the next phrases so they play without a gap.
  const name = settings.contactName?.trim() || (demoCase ? 'Priya' : '');
  if (name && verdict.risk !== 'safe') io.prefetch(t(lang, 'askTell', { name }), lang);
  io.prefetch(t(lang, 'done'), lang);
  await say(verdict.spoken_reply);
  if (signal.aborted) return;

  // 3. Family alert, only on spoken (or tapped) consent -----------------------
  let heardFamily = false;
  if (name && verdict.risk !== 'safe') {
    const answer = await askYesNo(io, lang, t(lang, 'askTell', { name }));
    if (signal.aborted) return;
    if (answer === 'yes') {
      io.setAlert({ status: 'sending' });
      const res = await sendAlert({ settings, verdict, transcript });
      if (signal.aborted) return;
      const sent = t(lang, 'sent', { name });
      const notSent = t(lang, 'notSent', { name });
      if (res.ok) {
        io.setAlert({ status: 'sent', message: sent });
        updateCheck(checkId, { alerted: true });
        markAlertSent();
        await say(sent);
        if (!demoCase) heardFamily = await awaitFamilyReply(io, settings, lang, name);
      } else if (demoCase && res.error === 'not_configured') {
        io.setAlert({ status: 'demo', text: res.text, message: sent });
        await say(sent);
      } else {
        io.setAlert({ status: 'failed', ...res, message: notSent });
        await say(notSent);
      }
    }
  }
  if (signal.aborted) return;

  // 4. Trusted Voice ------------------------------------------------------------
  // Skipped when the family already answered live: their fresh voice beats the recording.
  if (!heardFamily && verdict.risk === 'scam' && settings.contactName?.trim() && (await loadVoice())) {
    const answer = await askYesNo(io, lang, t(lang, 'askVoice', { name: settings.contactName.trim() }));
    if (answer === 'yes' && !signal.aborted) {
      io.show({ playingVoice: true });
      await playVoice(signal);
      io.show({ playingVoice: false });
    }
  }
  if (signal.aborted) return;

  io.show({ caption: '' });
  await say(t(lang, 'done'));
  io.show({ finished: true });
}

/**
 * After an alert: wait up to a minute for the family's Telegram reply and play it.
 * Pressing "Done" ends the wait (the session is aborted); a reply that arrives
 * later is offered on the home screen instead.
 * @returns {Promise<boolean>} true if a reply was played
 */
async function awaitFamilyReply(io, settings, lang, name) {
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
 * @returns {Promise<'yes'|'no'|null>}
 */
async function askYesNo(io, lang, question) {
  for (let attempt = 0; attempt < 2; attempt++) {
    if (io.signal.aborted) return null;
    io.show({ caption: question, interim: '' });
    const button = io.waitButton();
    await io.say(question, lang);
    if (io.signal.aborted) return null;

    const ctl = new AbortController();
    const onAbort = () => ctl.abort();
    io.signal.addEventListener('abort', onAbort);
    const voice = listen({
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
    const timeout = sleep(25000, ctl.signal).then(() => null);

    const answer = await Promise.race([button, voice, timeout]);
    ctl.abort(); // stops the mic and the timeout
    io.signal.removeEventListener('abort', onAbort);
    if (answer) {
      io.clearButton();
      io.show({ caption: '', interim: '' });
      return answer;
    }
  }
  io.clearButton();
  io.show({ caption: '', interim: '' });
  return null;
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
