// Daily check-in on the elder's phone: "How are you feeling today? And did any
// strange call or message trouble you?"
// They answer by voice (Gemini hears the mood) or tap one of three big buttons.
// The family sees it; "unwell" or "I need help" notifies them straight away.
// If they speak of a call or message that may be a scam, the scam check runs next
// on what they just said (returned as `scam`, started by App.jsx).
import { t } from './i18n.js';
import { isLang } from './languages.js';
import { cloudSpeechAvailable, listenAudio, markCloudSpeechDown } from './api.js';
import { record, recorderSupported, releaseMic } from './recorder.js';
import { deviceApi } from './deviceApi.js';

const never = new Promise(() => {});
// Resolves with null after `ms`, or at once when the signal aborts (X pressed): a
// cancelled check-in must not linger and later switch off the next check's mic.
const timeoutOrAbort = (ms, signal) =>
  new Promise((r) => {
    const id = setTimeout(() => r(null), ms);
    signal.addEventListener('abort', () => (clearTimeout(id), r(null)), { once: true });
  });
const TAPPED = {
  well: { mood: 'well', needsHelp: false, note: 'Tapped “I’m well”.' },
  okay: { mood: 'okay', needsHelp: false, note: 'Tapped “Not so well”.' },
  help: { mood: 'unwell', needsHelp: true, note: 'Tapped “I need help”.' },
};

async function hearCheckin(io, lang, signal) {
  if (!recorderSupported() || !(await cloudSpeechAvailable())) return never; // buttons only
  const rec = await record({ signal, silenceMs: 2500, maxWaitMs: 15000, maxTotalMs: 30000, onLevel: io.level, onSpeech: io.activity });
  if (rec.status !== 'ok') return rec.status === 'aborted' ? never : null;
  io.show({ mode: 'checking', caption: t(lang, 'checking') });
  const r = await listenAudio(rec.wav, { mode: 'checkin', lang, signal });
  if (!r.ok) {
    markCloudSpeechDown();
    return null;
  }
  return r.body.clarity === 'clear' && r.body.mood !== 'unclear' ? r.body : null;
}

/** @returns {Promise<'done'|'cancelled'|{scam: {transcript: string, lang: string}}>} */
export async function runCheckin(io, { lang, name }) {
  const { signal } = io;
  io.screen('checkin');
  io.show({ mode: 'listen', caption: t(lang, 'checkinAsk'), interim: '' });
  const tapped = io.waitChoice();
  await io.say(t(lang, 'checkinAsk'), lang);
  if (signal.aborted) return 'cancelled';

  const ctl = new AbortController();
  const onAbort = () => ctl.abort();
  signal.addEventListener('abort', onAbort);
  const timeout = timeoutOrAbort(45000, ctl.signal);
  let heard = null;
  let choice = null;
  // First answer wins: their voice, a button, or nothing for 45 s.
  const first = await Promise.race([tapped.then((c) => ({ c })), hearCheckin(io, lang, ctl.signal).then((v) => ({ v })), timeout]);
  ctl.abort();
  signal.removeEventListener('abort', onAbort);
  if (signal.aborted) return 'cancelled'; // the app has already moved on: leave its mic alone
  releaseMic();
  if (first?.c) choice = first.c;
  else if (first?.v) heard = first.v;
  else {
    // Voice wasn't clear: the three buttons stay up for one more try.
    io.show({ mode: 'listen', caption: t(lang, 'checkinAsk') });
    choice = await Promise.race([tapped, timeoutOrAbort(30000, signal)]);
  }
  if (signal.aborted) return 'cancelled';
  io.clearChoice();
  if (!heard && !choice) return 'cancelled';

  const body = heard
    ? { mood: heard.mood, needsHelp: heard.needs_help === true, note: heard.note, language: isLang(heard.language) ? heard.language : lang }
    : { ...TAPPED[choice], language: lang };
  let sent = false;
  io.show({ mode: 'checking', caption: t(lang, 'checking') }); // sending: not the live mic
  try {
    await deviceApi.checkin(body);
    sent = true;
  } catch {
    sent = false;
  }
  if (signal.aborted) return 'cancelled';
  io.show({ mode: 'listen', caption: '' });
  const replyLang = heard && isLang(heard.language) ? heard.language : lang;
  const reply = !sent
    ? t(replyLang, 'notSent', { name })
    : heard?.spoken_reply || t(replyLang, body.mood === 'well' ? 'ciWell' : 'ciTell', { name });
  await io.say(reply, replyLang);
  io.checkedIn?.(body);
  if (heard?.scam_worry && heard.transcript?.trim() && !signal.aborted) return { scam: { transcript: heard.transcript.trim(), lang: replyLang } };
  return 'done';
}
