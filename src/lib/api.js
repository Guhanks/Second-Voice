// Browser side of the two network calls, each with a safe local fallback.
import { keywordCheck, KEYWORD_FLOOR_SCORE } from './keywords.js';
import { t } from './i18n.js';
import { isLang } from './languages.js';
import { buildAlertText } from './alertText.js';
import { deviceToken } from './deviceApi.js';

// The server tries up to 3 models at 8 s each; after that the offline check answers.
const ANALYZE_TIMEOUT_MS = 26000;

/** A paired phone's token, so a number said in the call is checked against its own demo network. */
const authHeaders = (headers) => {
  const token = deviceToken();
  return token ? { ...headers, authorization: `Bearer ${token}` } : headers;
};

function offlineVerdict(kw, lang, aiError = null) {
  const strong = kw.score >= KEYWORD_FLOOR_SCORE;
  return {
    kw: { score: kw.score, hits: kw.hits.slice(0, 8), applied: false }, // tech trace (?debug=1)
    aiError, // why the AI didn't answer: { error, race } for the tech trace

    risk: strong ? 'scam' : 'suspicious',
    scam_type: 'other',
    reason: kw.hits.length
      ? `Offline keyword check matched: ${kw.hits.slice(0, 6).join(', ')}.`
      : 'Offline: could not reach the scam checker.',
    summary: 'Second Voice could not reach its checker, so it gave a cautious offline warning.',
    spoken_reply: t(lang, strong ? 'offlineScam' : 'offlineUnsure'),
    reply_language: lang,
    source: 'offline',
  };
}

/** Never throws (except on abort): falls back to the local keyword check. */
export async function analyseTranscript(transcript, lang, signal) {
  const kw = keywordCheck(transcript);
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return offlineVerdict(kw, lang);

  const ctl = new AbortController();
  const onAbort = () => ctl.abort();
  signal?.addEventListener('abort', onAbort);
  const timer = setTimeout(() => ctl.abort(), ANALYZE_TIMEOUT_MS);
  let aiError = null;
  try {
    const res = await fetch('/api/analyze', {
      method: 'POST',
      headers: authHeaders({ 'content-type': 'application/json' }),
      body: JSON.stringify({ transcript, lang }),
      signal: ctl.signal,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      aiError = { error: body.error || `http_${res.status}`, race: body.race };
      throw new Error(`analyze ${res.status}`);
    }
    return applyKeywordFloor(await res.json(), transcript, lang, 'llm');
  } catch (err) {
    if (signal?.aborted) throw err;
    return offlineVerdict(kw, lang, aiError || { error: ctl.signal.aborted ? 'phone_timeout' : 'network' });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

/** Safety floor: high-signal words present but the model said "safe" -> be cautious. */
export function applyKeywordFloor(v, transcript, lang, source) {
  const kw = keywordCheck(transcript);
  const replyLang = isLang(v.reply_language) ? v.reply_language : lang;
  const applied = v.risk === 'safe' && kw.score >= KEYWORD_FLOOR_SCORE;
  const trace = { score: kw.score, hits: kw.hits.slice(0, 8), applied }; // tech trace (?debug=1)
  if (applied) {
    return {
      ...v,
      kw: trace,
      risk: 'suspicious',
      reason: `${v.reason} (Raised to suspicious: high-risk words heard: ${kw.hits.slice(0, 4).join(', ')}.)`,
      spoken_reply: t(replyLang, 'fbSuspicious'),
      reply_language: replyLang,
      source: `${source}+floor`,
    };
  }
  return { ...v, kw: trace, reply_language: replyLang, source };
}

// ---------- Recorded voice -> Gemini (/api/listen) ------------------------------

let cloud = null;
/** Is server-side speech recognition usable right now? (Gemini key set and online.) */
export function cloudSpeechAvailable() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return Promise.resolve(false);
  cloud ??= fetch('/api/health', { signal: AbortSignal.timeout(4000) })
    .then((r) => r.json())
    .then((h) => Boolean(h.gemini))
    .catch(() => {
      cloud = null; // try again next session
      return false;
    });
  return cloud;
}
/** Stop using server-side speech for a while (quota used up, key rejected, offline). */
export function markCloudSpeechDown() {
  cloud = Promise.resolve(false);
  setTimeout(() => (cloud = null), 60000);
}

const LISTEN_TIMEOUT = { describe: 32000, yesno: 18000, checkin: 24000, callguard: 25000 };

/**
 * Send recorded WAV to /api/listen. Never throws except on abort.
 * @returns {Promise<{ok:true, body:object} | {ok:false, error:string, status?:number}>}
 */
export async function listenAudio(wav, { mode = 'describe', lang, question, context, signal } = {}) {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError'); // already answered: send nothing
  const ctl = new AbortController();
  const onAbort = () => ctl.abort();
  signal?.addEventListener('abort', onAbort);
  const timer = setTimeout(() => ctl.abort(), LISTEN_TIMEOUT[mode] || 32000);
  const qs = new URLSearchParams({ mode });
  if (lang) qs.set('lang', lang);
  if (question) qs.set('q', question.slice(0, 300));
  if (context) qs.set('ctx', context.slice(0, 600)); // Call Guard: notes on the call so far
  const t0 = performance.now();
  // For the tech trace (?debug=1): how big the audio was and how long the round trip took.
  const sent = { audioBytes: wav.size ?? wav.byteLength ?? wav.length };
  try {
    const res = await fetch(`/api/listen?${qs}`, {
      method: 'POST',
      headers: authHeaders({ 'content-type': 'audio/wav' }),
      body: wav,
      signal: ctl.signal,
    });
    const body = await res.json().catch(() => ({}));
    const roundTripMs = Math.round(performance.now() - t0);
    return res.ok
      ? { ok: true, body, ...sent, roundTripMs }
      : { ok: false, status: res.status, error: body.error || 'error', race: body.race, ...sent, roundTripMs };
  } catch (err) {
    if (signal?.aborted) throw err;
    return { ok: false, error: ctl.signal.aborted ? 'phone_timeout' : 'network', ...sent, roundTripMs: Math.round(performance.now() - t0) };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

/**
 * The elder said yes: tell the family. A paired phone sends to its household
 * (free push to every family member's phone); an unpaired phone can still use
 * the optional Telegram bot. WhatsApp/SMS links are the always-free fallback.
 * Returns { ok, error?, text, waLink?, smsLink? }
 */
export async function sendAlert({ settings, verdict, transcript, language, moneyAtRisk = false }) {
  const payload = {
    verdict: {
      risk: verdict.risk,
      scam_type: verdict.scam_type,
      reason: verdict.reason,
      summary: verdict.summary,
    },
    transcript: transcript || '',
    language,
    live: verdict.live === true, // Call Guard: heard during the call
    moneyAtRisk: moneyAtRisk === true, // golden hour: a code, PIN or app had already gone to the caller
    chatId: settings.chatId?.trim() || undefined,
    elderName: settings.elderName,
  };
  const text = buildAlertText({
    elderName: settings.elderName,
    risk: verdict.risk,
    scamType: verdict.scam_type,
    reason: verdict.reason,
    summary: verdict.summary,
    transcript,
    moneyAtRisk,
  });
  let digits = (settings.phone || '').replace(/\D/g, '');
  if (digits.length === 10) digits = `91${digits}`;
  const links = digits
    ? {
        waLink: `https://wa.me/${digits}?text=${encodeURIComponent(text)}`,
        smsLink: `sms:+${digits}?body=${encodeURIComponent(text)}`,
      }
    : {};
  const headers = { 'content-type': 'application/json' };
  const token = deviceToken();
  if (token) headers.authorization = `Bearer ${token}`;
  try {
    const res = await fetch('/api/alert', { method: 'POST', headers, body: JSON.stringify(payload) });
    const body = await res.json().catch(() => ({}));
    return { ok: res.ok && body.ok !== false, error: body.error, text, ...links };
  } catch {
    return { ok: false, error: 'network', text, ...links };
  }
}
