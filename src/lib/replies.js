// Voice (or text) replies from the family, sent to the Telegram bot after an alert.
// The server reads them from Telegram; this file asks for new ones and plays them.

const ALERT_KEY = 'second-voice.lastAlertAt';
const HEARD_KEY = 'second-voice.heardReplies';
const DAY_S = 24 * 3600;

const read = (k, d) => {
  try {
    return JSON.parse(localStorage.getItem(k)) ?? d;
  } catch {
    return d;
  }
};
const write = (k, v) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* ignore */
  }
};

/** Remember when the last alert went out (unix seconds): only replies after it count. */
export const markAlertSent = () => write(ALERT_KEY, Math.floor(Date.now() / 1000) - 5);
export const lastAlertAt = () => read(ALERT_KEY, 0);

export function markHeard(id) {
  write(HEARD_KEY, [id, ...read(HEARD_KEY, []).filter((x) => x !== id)].slice(0, 100));
}

const query = (settings, extra) => {
  const p = new URLSearchParams(extra);
  if (settings.chatId?.trim()) p.set('chatId', settings.chatId.trim());
  return p.toString();
};

/** Replies after the last alert (within a day) that have not been played yet. Never throws. */
export async function fetchNewReplies(settings, { signal } = {}) {
  const since = lastAlertAt();
  if (!since || Date.now() / 1000 - since > DAY_S) return [];
  try {
    const res = await fetch(`/api/replies?${query(settings, { since })}`, { signal });
    if (!res.ok) return [];
    const { replies = [] } = await res.json();
    const heard = new Set(read(HEARD_KEY, []));
    return replies.filter((r) => !heard.has(r.id));
  } catch {
    return [];
  }
}

/** Poll until a reply arrives, the time runs out, or the signal aborts. */
export async function waitForReply(settings, { signal, timeoutMs = 60000, everyMs = 4000 } = {}) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end && !signal?.aborted) {
    const [first] = await fetchNewReplies(settings, { signal });
    if (first) return first;
    await new Promise((r) => {
      const id = setTimeout(r, everyMs);
      signal?.addEventListener('abort', () => (clearTimeout(id), r()), { once: true });
    });
  }
  return null;
}

/** Play a voice reply. Resolves true if it played to the end (or was stopped). */
export async function playReply(settings, reply, signal) {
  const audio = new Audio(`/api/reply-audio?${query(settings, { id: reply.id })}`);
  try {
    await audio.play();
    await new Promise((resolve) => {
      audio.onended = resolve;
      audio.onerror = resolve;
      signal?.addEventListener('abort', () => (audio.pause(), resolve()), { once: true });
      setTimeout(resolve, Math.max(15, (reply.duration || 60) + 10) * 1000);
    });
    markHeard(reply.id);
    return true;
  } catch {
    return false;
  }
}
