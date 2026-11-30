// Browser side of the two network calls, each with a safe local fallback.
import { keywordCheck } from './keywords.js';
import { t } from './i18n.js';
import { isLang } from './languages.js';
import { buildAlertText } from './alertText.js';

// The server tries up to 3 models at 8 s each; after that the offline check answers.
const ANALYZE_TIMEOUT_MS = 26000;

function offlineVerdict(kw, lang) {
  const strong = kw.score >= 3;
  return {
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
  try {
    const res = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ transcript, lang }),
      signal: ctl.signal,
    });
    if (!res.ok) throw new Error(`analyze ${res.status}`);
    const v = await res.json();
    const replyLang = isLang(v.reply_language) ? v.reply_language : lang;
    // Safety floor: high-signal words present but the model said "safe" -> be cautious.
    if (v.risk === 'safe' && kw.score >= 3) {
      return {
        ...v,
        risk: 'suspicious',
        reason: `${v.reason} (Raised to suspicious: high-risk words heard: ${kw.hits.slice(0, 4).join(', ')}.)`,
        spoken_reply: t(replyLang, 'fbSuspicious'),
        reply_language: replyLang,
        source: 'llm+floor',
      };
    }
    return { ...v, reply_language: replyLang, source: 'llm' };
  } catch (err) {
    if (signal?.aborted) throw err;
    return offlineVerdict(kw, lang);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

/** Returns { ok, error?, text, waLink?, smsLink? } */
export async function sendAlert({ settings, verdict, transcript }) {
  const payload = {
    chatId: settings.chatId?.trim() || undefined,
    elderName: settings.elderName,
    risk: verdict.risk,
    scamType: verdict.scam_type,
    reason: verdict.reason,
    summary: verdict.summary,
    transcript: transcript || '',
    timestamp: new Date().toISOString(),
  };
  const text = buildAlertText(payload);
  const digits = (settings.phone || '').replace(/\D/g, '');
  const links = digits
    ? {
        waLink: `https://wa.me/${digits}?text=${encodeURIComponent(text)}`,
        smsLink: `sms:+${digits}?body=${encodeURIComponent(text)}`,
      }
    : {};
  try {
    const res = await fetch('/api/alert', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const body = await res.json().catch(() => ({}));
    return { ok: res.ok, error: body.error, text, ...links };
  } catch {
    return { ok: false, error: 'network', text, ...links };
  }
}
