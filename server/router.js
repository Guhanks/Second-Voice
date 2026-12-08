// One API router shared by the production server (server/index.js, used by
// Docker) and the Vite dev server, so both behave identically.
//
// Three kinds of caller:
//   - anyone:   health, analyze/listen/tts (the voice check works unpaired), impact
//   - family:   the Family app, signed in with a member token
//   - elder:    the elder's paired phone, signed in with a device token
//   - partner:  the Partner console (bank, care home...), signed in with a partner token
// Tokens travel as "Authorization: Bearer <token>", or ?token= for the few GET
// routes that a browser opens directly (live events, audio).
import { analyze } from './analyze.js';
import { alert as telegramAlert } from './alert.js';
import { tts } from './tts.js';
import { listen, MAX_AUDIO_BYTES } from './listen.js';
import { transcribe, MAX_AUDIO_B64 } from './transcribe.js';
import { replies, replyAudio } from './replies.js';
import { purgeOld } from './db.js';
import {
  HttpError,
  addReply,
  createHousehold,
  createInvite,
  createPairCode,
  deleteVoice,
  deviceByToken,
  deviceProfile,
  familyState,
  getAlert,
  getVoice,
  impactStats,
  joinInvite,
  logEvent,
  markAlert,
  MAX_VOICE_BYTES,
  memberByToken,
  pairDevice,
  publishToOrg,
  recordAlert,
  recordCheck,
  removeDevice,
  saveVoice,
  updateHousehold,
} from './households.js';
import { notify, subscribe, unsubscribe, vapidKeys } from './push.js';
import { listenTo, publish } from './live.js';
import { checkNumber, familyViewer, partnerViewer, reportNumber, topNumbers } from './numbers.js';
import { notifyMissedCheckins, recordCheckin } from './checkin.js';
import { nextStory } from './stories.js';
import { createDemoHousehold } from './demo.js';
import { createDemoOrg } from './partnerDemo.js';
import {
  createOrg,
  currentEnrollCode,
  describeCode,
  newEnrollCode,
  overview,
  partnerByToken,
  radar,
  report,
  roster,
} from './partners.js';
import { buildReport } from './report.js';
import { buildAlertText } from '../src/lib/alertText.js';

export const MAX_JSON_BYTES = 64 * 1024;

/** Which optional keys are configured. Never returns the values. */
export function health() {
  return {
    status: 200,
    body: {
      ok: true,
      gemini: Boolean(process.env.GEMINI_API_KEY),
      telegram: Boolean(process.env.TELEGRAM_BOT_TOKEN),
      push: true, // Web Push needs no key: one is generated on first start
      // Real calls to the 1930 helpline only when switched on for launch; off while testing.
      emergencyCalls: process.env.ALLOW_EMERGENCY_CALLS === 'true',
    },
  };
}

// ---------- Alert: the elder said "yes, tell my family" -----------------------

async function sendAlert({ device, body }) {
  const verdict = body?.verdict || {};
  const results = { stored: false, push: 0, live: 0, telegram: false };
  let alertRec = null;
  if (device) {
    alertRec = recordAlert(device, body);
    results.stored = true;
    const profile = deviceProfile(device);
    const label = { scam: 'may be on a SCAM call', suspicious: 'got a suspicious call', safe: 'checked a call' }[alertRec.risk];
    results.live = publish('household', device.household_id, 'alert', alertRec);
    publishToOrg(device.household_id, 'alert', { at: alertRec.createdAt, risk: alertRec.risk }); // a count, no words
    const push = await notify({
      householdId: device.household_id,
      payload: {
        title: `⚠️ ${profile.elderName} ${label}`,
        body: `${alertRec.summary || alertRec.reason} Tap to call them now.`,
        url: `/family/alert/${alertRec.id}`,
        tag: alertRec.id,
      },
    }).catch(() => ({ sent: 0 }));
    results.push = push.sent;
  }
  // Optional extra channel, only if the server has a Telegram bot configured.
  if (process.env.TELEGRAM_BOT_TOKEN && (body?.chatId || process.env.TELEGRAM_CHAT_ID)) {
    const t = await telegramAlert({
      chatId: body.chatId,
      elderName: body.elderName || (device ? deviceProfile(device).elderName : ''),
      risk: verdict.risk,
      scamType: verdict.scam_type,
      reason: verdict.reason,
      summary: verdict.summary,
      transcript: body.transcript,
      timestamp: new Date().toISOString(),
    });
    results.telegram = t.status === 200;
  }
  const delivered = results.push > 0 || results.live > 0 || results.telegram;
  const text = buildAlertText({
    elderName: body?.elderName || (device ? deviceProfile(device).elderName : ''),
    risk: verdict.risk,
    scamType: verdict.scam_type,
    reason: verdict.reason,
    summary: verdict.summary,
    transcript: body?.transcript,
  });
  if (!device && !results.telegram) return { status: 503, body: { error: 'not_configured', text } };
  // Stored, but no family phone is reachable right now: say so honestly.
  if (!delivered) return { status: 202, body: { ok: false, error: 'no_family_device', alertId: alertRec?.id, results, text } };
  return { status: 200, body: { ok: true, alertId: alertRec?.id, results, text } };
}

// ---------- Live events (Server-Sent Events) -----------------------------------

const sse = (kind, id, hello) => ({
  sse: (send) => {
    send('hello', hello);
    return listenTo(kind, id, send);
  },
});

// ---------- Route table ----------------------------------------------------------
// [method, path (string or RegExp), handler(ctx), options]
// options.auth: 'member' | 'device' | 'device?' (optional) | 'partner'   options.raw: max bytes
// options.limit: 'ai' for routes that spend Gemini quota
const R = (method, path, handler, options = {}) => ({ method, path, handler, ...options });

const routes = [
  R('GET', '/api/health', () => health()),
  R('POST', '/api/analyze', ({ body }) => analyze(body), { limit: 'ai' }),
  R('POST', '/api/listen', ({ raw, query }) => listen({ audio: raw, params: query }), { raw: MAX_AUDIO_BYTES, limit: 'ai' }),
  R('POST', '/api/tts', ({ body }) => tts(body), { limit: 'ai' }),
  // Speech-to-text only (base64 audio in JSON), for clients that want a transcript first.
  R('POST', '/api/transcribe', ({ body }) => transcribe(body), { limit: 'ai', jsonLimit: MAX_AUDIO_B64 + 64 * 1024 }),
  // Optional Telegram channel: family voice/text replies to the bot, played on the elder's phone.
  R('GET', '/api/replies', ({ query }) => replies(query)),
  R('GET', '/api/reply-audio', ({ query }) => replyAudio(query)),
  R('POST', '/api/alert', sendAlert, { auth: 'device?' }),
  R('GET', '/api/impact', () => impactStats()),
  R('GET', '/api/stories/next', ({ query }) => nextStory({ lang: query.get('lang'), after: query.get('after') }), { limit: 'ai' }),
  R('GET', '/api/push/key', () => ({ publicKey: vapidKeys().publicKey })),

  // Family app
  R('POST', '/api/family/household', ({ body }) => {
    const out = createHousehold(body);
    logEvent('household_created', out.householdId);
    return { status: 201, body: out };
  }, { limit: 'signup' }),
  R('POST', '/api/family/join', ({ body }) => joinInvite(body), { limit: 'signup' }),
  R('POST', '/api/family/demo', ({ body }) => ({ status: 201, body: createDemoHousehold({ orgCode: body?.orgCode }) }), { limit: 'signup' }),
  R('GET', '/api/family/state', ({ member }) => familyState(member), { auth: 'member' }),
  R('PATCH', '/api/family/household', ({ member, body }) => updateHousehold(member, body), { auth: 'member' }),
  R('POST', '/api/family/pair-code', ({ member }) => createPairCode(member), { auth: 'member' }),
  R('POST', '/api/family/invite', ({ member }) => createInvite(member), { auth: 'member' }),
  R('DELETE', /^\/api\/family\/devices\/([\w-]+)$/, ({ member, m }) => removeDevice(member, m[1]), { auth: 'member' }),
  R('GET', /^\/api\/family\/alerts\/([\w-]+)$/, ({ member, m }) => getAlert(member.household_id, m[1]), { auth: 'member' }),
  R('POST', /^\/api\/family\/alerts\/([\w-]+)\/(seen|resolved)$/, ({ member, m }) => markAlert(member, m[1], m[2]), { auth: 'member' }),
  R('GET', /^\/api\/family\/alerts\/([\w-]+)\/report$/, ({ member, m }) => {
    const a = getAlert(member.household_id, m[1]);
    return buildReport({ alert: a, elderName: familyState(member).household.elderName, reporterName: member.name, reporterPhone: member.phone });
  }, { auth: 'member' }),
  R('POST', /^\/api\/family\/(?:alerts\/([\w-]+)\/)?reply$/, ({ member, m, body }) => {
    const reply = addReply(member, m[1], body);
    const heard = publish('device', member.household_id, 'reply', reply);
    publish('household', member.household_id, 'reply', reply);
    return { ...reply, deliveredLive: heard > 0 };
  }, { auth: 'member' }),
  R('POST', '/api/family/push', ({ member, body }) => subscribe(member, body), { auth: 'member' }),
  R('DELETE', '/api/family/push', ({ member, body }) => unsubscribe(member, body?.endpoint), { auth: 'member' }),
  R('POST', '/api/family/push/test', async ({ member }) =>
    notify({
      householdId: member.household_id,
      memberIds: [member.id],
      payload: { title: 'Second Voice is ready', body: 'This is how an alert will reach you.', url: '/family', tag: 'test' },
    }), { auth: 'member' }),
  R('PUT', '/api/family/voice', ({ member, raw, headers }) => saveVoice(member, raw, headers['content-type']), { auth: 'member', raw: MAX_VOICE_BYTES }),
  R('GET', '/api/family/voice', ({ member }) => getVoice(member.household_id), { auth: 'member' }),
  R('DELETE', '/api/family/voice', ({ member }) => deleteVoice(member), { auth: 'member' }),
  R('GET', '/api/family/events', ({ member }) => sse('household', member.household_id, { ok: true }), { auth: 'member' }),

  // The elder's paired phone
  R('POST', '/api/device/pair', ({ body }) => pairDevice(body), { limit: 'signup' }),
  R('GET', '/api/device/profile', ({ device }) => deviceProfile(device), { auth: 'device' }),
  R('GET', '/api/device/voice', ({ device }) => getVoice(device.household_id), { auth: 'device' }),
  R('POST', '/api/device/check', ({ device, body }) => recordCheck(device, body), { auth: 'device?' }),
  R('POST', '/api/device/checkin', ({ device, body }) => recordCheckin(device, body), { auth: 'device' }),
  R('GET', '/api/device/events', ({ device }) => sse('device', device.household_id, { ok: true }), { auth: 'device' }),

  // Partner console (banks, insurers, care homes, NGOs, resident associations)
  R('POST', '/api/partner/org', ({ body }) => ({ status: 201, body: createOrg(body) }), { limit: 'signup' }),
  R('POST', '/api/partner/demo', () => ({ status: 201, body: createDemoOrg() }), { limit: 'signup' }),
  R('GET', /^\/api\/partner\/code\/([\w-]+)$/, ({ m }) => describeCode(m[1])), // public: "Protected by <name>"
  R('GET', '/api/partner/overview', ({ partner }) => overview(partner), { auth: 'partner' }),
  R('GET', '/api/partner/radar', ({ partner }) => radar(partner), { auth: 'partner' }),
  R('GET', '/api/partner/roster', ({ partner }) => roster(partner), { auth: 'partner' }),
  R('GET', '/api/partner/report', ({ partner }) => report(partner), { auth: 'partner' }),
  R('GET', '/api/partner/enroll', ({ partner }) => currentEnrollCode(partner), { auth: 'partner' }),
  R('POST', '/api/partner/enroll', ({ partner }) => newEnrollCode(partner), { auth: 'partner' }),
  R('GET', '/api/partner/events', ({ partner }) => sse('org', partner.org_id, { ok: true }), { auth: 'partner' }),
  R('GET', '/api/partner/numbers', ({ partner }) => topNumbers(partnerViewer(partner)), { auth: 'partner' }),
  R('GET', '/api/partner/numbers/check', ({ partner, query }) => checkNumber(query.get('n'), partnerViewer(partner)), { auth: 'partner' }),

  // Scam Number Network: families report the number that called; everyone can check one.
  R('POST', '/api/family/numbers', ({ member, body }) => reportNumber(member, body), { auth: 'member', limit: 'signup' }),
  R('GET', '/api/family/numbers/check', ({ member, query }) => checkNumber(query.get('n'), familyViewer(member)), { auth: 'member' }),
];

// ---------- Rate limits (per IP, per minute) ----------------------------------

const LIMITS = { ai: 30, signup: 10, default: 240 };
const buckets = new Map();
function rateLimited(ip, kind) {
  const k = `${kind}|${ip}`;
  const t = Date.now();
  const b = buckets.get(k);
  if (!b || t - b.start > 60000) {
    buckets.set(k, { start: t, n: 1 });
    if (buckets.size > 5000) for (const [key, v] of buckets) if (t - v.start > 60000) buckets.delete(key);
    return false;
  }
  b.n += 1;
  return b.n > LIMITS[kind];
}

// ---------- Dispatch ---------------------------------------------------------------

function findRoute(method, pathname) {
  let pathMatched = false;
  for (const r of routes) {
    const m = typeof r.path === 'string' ? (r.path === pathname ? [pathname] : null) : r.path.exec(pathname);
    if (!m) continue;
    pathMatched = true;
    if (r.method === method || (method === 'HEAD' && r.method === 'GET')) return { route: r, m };
  }
  return { pathMatched };
}

const bearer = (headers, query) => {
  const h = headers?.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : query?.get?.('token') || null;
};

function normalise(out) {
  if (out && typeof out === 'object' && (out.sse || out.audio)) return out;
  if (out && typeof out === 'object' && typeof out.status === 'number' && 'body' in out) return out;
  return { status: 200, body: out ?? { ok: true } };
}

/**
 * Route one request. ctx: { body, raw, query (URLSearchParams), headers, ip }.
 * Returns { status, body } | { status, audio, type } | { sse } | null (not an API path).
 */
export async function routeApi(method, pathname, ctx = {}) {
  if (!pathname.startsWith('/api/')) return null;
  const { route, m, pathMatched } = findRoute(method, pathname);
  if (!route) return { status: pathMatched ? 405 : 404, body: { error: pathMatched ? 'method_not_allowed' : 'not_found' } };
  const query = ctx.query || new URLSearchParams();
  const headers = ctx.headers || {};
  if ((method !== 'GET' || route.limit) && rateLimited(ctx.ip || '?', route.limit || 'default'))
    return { status: 429, body: { error: 'too_many_requests' } };
  try {
    const call = { ...ctx, query, headers, m };
    if (route.auth) {
      const token = bearer(headers, query);
      const kind = route.auth.replace('?', '');
      const who = { member: memberByToken, device: deviceByToken, partner: partnerByToken }[kind](token);
      if (!who && !route.auth.endsWith('?')) return { status: 401, body: { error: 'sign_in_required' } };
      call[kind] = who;
    }
    return normalise(await route.handler(call));
  } catch (err) {
    if (err instanceof HttpError) return { status: err.status, body: { error: err.error } };
    throw err;
  }
}

/** Read a request body up to `limit` bytes; throws {status:413} beyond it. */
export async function readBody(req, limit) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('too large'), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** Read, route and answer one API request (used by both servers). */
export async function serveApi(req, res, url) {
  const { route } = findRoute(req.method, url.pathname);
  const ctx = {
    query: url.searchParams,
    headers: req.headers,
    ip: String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '?').split(',')[0].trim(),
  };
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const buf = await readBody(req, route?.raw || route?.jsonLimit || MAX_JSON_BYTES);
    if (route?.raw) ctx.raw = buf;
    else {
      try {
        ctx.body = JSON.parse(buf.toString('utf8') || '{}');
      } catch {
        ctx.body = null; // handlers reject invalid input with a 400
      }
    }
  }
  const out = await routeApi(req.method, url.pathname, ctx);
  if (out.sse) {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
    const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    const stop = out.sse(send);
    const ping = setInterval(() => res.write(': ping\n\n'), 25000); // keeps proxies and tunnels open
    req.on('close', () => {
      clearInterval(ping);
      stop?.();
    });
    return;
  }
  if (out.audio) {
    res.writeHead(out.status || 200, { 'content-type': out.type, 'cache-control': 'no-store' });
    return res.end(out.audio);
  }
  res.writeHead(out.status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(req.method === 'HEAD' ? undefined : JSON.stringify(out.body));
}

// Housekeeping: delete anything past the retention window (at start, then every
// 6 hours), and tell families about missed daily check-ins (every 5 minutes).
let timers = null;
export function startHousekeeping() {
  if (timers) return;
  purgeOld();
  const missed = () => notifyMissedCheckins().catch((e) => console.warn('missed check-in job', e.message));
  timers = [setInterval(purgeOld, 6 * 3600 * 1000), setInterval(missed, 5 * 60 * 1000)];
  timers.forEach((t) => t.unref?.());
  missed();
}
