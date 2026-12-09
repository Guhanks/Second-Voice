// Per-caller limits, so nobody can burn the Gemini quota or flood the database.
// Kept in memory: right for one server process (Render, the laptop). Several
// instances would move these counters to Redis (see ARCHITECTURE.md).
//
//   per minute:  ai 30 · report 20 · signup 10 · everything else 240
//   per day:     ai 300 per IP (AI_DAILY_PER_IP; 0 = off; this machine is exempt)
//   at once:     6 AI calls per IP, 30 in total; more get "busy" instead of queueing

export const LIMITS = { ai: 30, report: 20, signup: 10, default: 240 };
const AI_PER_DAY = () => Number(process.env.AI_DAILY_PER_IP ?? 300);
const AI_AT_ONCE_PER_IP = 6;
const AI_AT_ONCE_TOTAL = 30;

const buckets = new Map();
function over(key, ms, max) {
  if (!max) return false;
  const t = Date.now();
  const b = buckets.get(key);
  if (!b || t - b.start > ms) {
    buckets.set(key, { start: t, n: 1, ms });
    if (buckets.size > 20000) for (const [k, v] of buckets) if (t - v.start > v.ms) buckets.delete(k);
    return false;
  }
  b.n += 1;
  return b.n > max;
}

const inflight = new Map();
let inflightTotal = 0;
const tooMany = (error) => ({ status: 429, body: { error } });
const LOOPBACK = /^(?:::1|127\.|::ffff:127\.)/;

/**
 * May this caller make one more request of this kind? Returns { error } (a 429
 * response) or { release }, to be called when an AI request finishes.
 */
export function admit(ip, kind) {
  const who = ip || '?';
  if (over(`${kind}|${who}`, 60000, LIMITS[kind] ?? LIMITS.default)) return { error: tooMany('too_many_requests') };
  if (kind !== 'ai') return { release: () => {} };
  if (!LOOPBACK.test(who) && over(`day|${who}`, 86400000, AI_PER_DAY())) return { error: tooMany('daily_limit') };
  const mine = inflight.get(who) || 0;
  if (mine >= AI_AT_ONCE_PER_IP || inflightTotal >= AI_AT_ONCE_TOTAL) return { error: tooMany('busy') };
  inflight.set(who, mine + 1);
  inflightTotal += 1;
  let done = false;
  return {
    release: () => {
      if (done) return;
      done = true;
      inflightTotal -= 1;
      const left = (inflight.get(who) || 1) - 1;
      if (left > 0) inflight.set(who, left);
      else inflight.delete(who);
    },
  };
}

// A proxy on this machine or the host's private network (cloudflared, Render's
// load balancer, Docker): only the X-Forwarded-For entries it appended, read
// from the right, are trusted. Entries further left are whatever the caller sent.
const PRIVATE_PEER = /^(?:::ffff:)?(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|169\.254\.)|^::1$|^f[cd][0-9a-f]{2}:/i;

/**
 * The caller's IP for rate limits. TRUST_PROXY = how many proxies sit in front
 * (0 = none: use the socket address). Unset: 1 if the direct peer is a private
 * address, else 0.
 */
export function clientIp(headers = {}, peer = '?') {
  const from = String(peer || '?');
  const forwarded = String(headers['x-forwarded-for'] || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const setting = process.env.TRUST_PROXY;
  const hops = setting === undefined || setting === '' ? (PRIVATE_PEER.test(from) ? 1 : 0) : Math.max(0, Number(setting) || 0);
  if (!forwarded.length || !hops) return from;
  return forwarded[Math.max(0, forwarded.length - hops)];
}

/** Tests only: forget every counter. */
export function resetLimitsForTests() {
  buckets.clear();
  inflight.clear();
  inflightTotal = 0;
}
