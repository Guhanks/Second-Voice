// The real phone line (Twilio): a scammer dials a normal phone number, Twilio rings
// the elder's real phone, and Call Guard checks the live call on the server.
//
//   caller ──phone network──▶ Twilio number ──<Dial>──▶ elder's phone (rings normally)
//                                  │
//                                  └─<Stream> the CALLER's audio only ──▶ /api/twilio/stream
//
// Privacy, by design:
//   - the family member switches the line on for the elder (with the elder's
//     agreement), once, in Settings; nothing listens on any other call;
//   - only the CALLER's voice is streamed (Twilio's inbound track): the elder's own
//     voice never reaches the server;
//   - the server holds at most KEEP_MS of audio, in memory; each check sends ONE
//     15-second piece, at most MAX_SNIPPETS (~2 min) per call, then checking stops;
//     nothing is stored or written to disk;
//   - context between snippets is a one-line AI summary, not audio or words;
//   - the family gets the scam type and a one-line summary, never the call's words.
//
// Needs TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN (Render → Environment). Every
// webhook is checked against Twilio's signature, and the audio stream needs a
// one-time token from that webhook, so no one else can use the line.

import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { getDb, now } from './db.js';
import { HttpError } from './households.js';
import { listen as listenAudio } from './listen.js';
import { t } from '../src/lib/i18n.js';
import { isLang, LANGS } from '../src/lib/languages.js';

export const LINE = {
  RATE: 8000, // Twilio streams 8 kHz mu-law
  SNIPPET_MS: 15000, // audio sent per check
  KEEP_MS: 17000, // audio held in memory at any moment
  FIRST_MS: 5000,
  EVERY_MS: 10000,
  MIN_HEARD_MS: 1500, // skip a check if the caller hardly spoke since the last one
  MAX_SNIPPETS: 8, // at most 8 pieces (~2 min) of a call are ever checked
  MAX_CALL_MS: 10 * 60 * 1000,
  TOKEN_MS: 2 * 60 * 1000,
};

const sid = () => (process.env.TWILIO_ACCOUNT_SID || '').trim();
const token = () => (process.env.TWILIO_AUTH_TOKEN || '').trim();
export const twilioReady = () => /^AC[0-9a-f]{32}$/i.test(sid()) && token().length >= 16;

// ---------- Which family the line belongs to (one line per server) ------------

/** "98765 43210", "+91 98765-43210", "098765..." -> "+919876543210"; other countries as given in E.164. */
export function e164(raw) {
  const s = String(raw || '').trim();
  const d = s.replace(/\D/g, '');
  if (s.startsWith('+') && d.length >= 8 && d.length <= 15) return `+${d}`;
  const local = d.replace(/^(?:91|0)(?=\d{10}$)/, '');
  if (/^[6-9]\d{9}$/.test(local)) return `+91${local}`;
  return null;
}

function lineRow() {
  return (
    getDb()
      .prepare(
        `SELECT l.household_id, l.elder_phone, h.elder_name, h.elder_lang
         FROM phone_line l JOIN households h ON h.id = l.household_id WHERE l.id = 1`,
      )
      .get() || null
  );
}

export function phoneLineState(member) {
  const row = lineRow();
  const mine = row?.household_id === member.household_id;
  return {
    ready: twilioReady(),
    on: Boolean(mine),
    elderPhone: mine ? row.elder_phone : '',
    usedByOther: Boolean(row && !mine),
  };
}

export function setPhoneLine(member, body) {
  const phone = e164(body?.elderPhone);
  if (!phone) throw new HttpError(400, 'bad_phone');
  if (body?.agreed !== true) throw new HttpError(400, 'agreement_required');
  getDb()
    .prepare(
      `INSERT INTO phone_line (id, household_id, elder_phone, updated_at) VALUES (1, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET household_id = excluded.household_id, elder_phone = excluded.elder_phone, updated_at = excluded.updated_at`,
    )
    .run(member.household_id, phone, now());
  return phoneLineState(member);
}

export function clearPhoneLine(member) {
  getDb().prepare('DELETE FROM phone_line WHERE id = 1 AND household_id = ?').run(member.household_id);
  return phoneLineState(member);
}

// ---------- Twilio webhook: an incoming call ----------------------------------

/** Twilio's request signature: HMAC-SHA1 over the URL plus the sorted POST params. */
export function twilioSignature(authToken, url, params) {
  const data = Object.keys(params)
    .sort()
    .reduce((acc, k) => acc + k + params[k], url);
  return createHmac('sha1', authToken).update(Buffer.from(data, 'utf8')).digest('base64');
}

function signatureOk(headers, url, params) {
  const got = String(headers['x-twilio-signature'] || '');
  const want = twilioSignature(token(), url, params);
  const a = Buffer.from(got);
  const b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The public URL Twilio called (behind Render's proxy the socket is plain HTTP). */
function publicUrl(headers, pathAndQuery) {
  const base = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
  if (base) return base + pathAndQuery;
  const proto = String(headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
  return `${proto}://${headers.host}${pathAndQuery}`;
}

const xml = (s) => String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]);
const twiml = (inner) => ({ status: 200, audio: Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><Response>${inner}</Response>`), type: 'text/xml' });

// Languages Twilio's Google voices speak; the rest hear the English line.
const SAY_LANGS = new Set(['en', 'hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr', 'gu', 'pa']);
export function sayLine(lang, text) {
  const l = SAY_LANGS.has(lang) ? lang : 'en';
  const code = LANGS[l].bcp47;
  return `<Say voice="Google.${code}-Standard-A" language="${code}">${xml(text)}</Say>`;
}
const fixed = (lang, key) => (SAY_LANGS.has(lang) ? t(lang, key) : t('en', key));

const pending = new Map(); // one-time stream token -> { householdId, lang, until }

/** POST /api/twilio/voice (Twilio, form-encoded): answer with TwiML. */
export function incomingCall({ raw, headers, query }) {
  if (!twilioReady()) return twiml(sayLine('en', 'This line is not set up yet. Goodbye.') + '<Hangup/>');
  const params = Object.fromEntries(new URLSearchParams(raw?.toString('utf8') || ''));
  const qs = query?.toString() ? `?${query.toString()}` : '';
  if (!signatureOk(headers, publicUrl(headers, `/api/twilio/voice${qs}`), params)) return { status: 403, body: { error: 'bad_signature' } };
  const line = lineRow();
  if (!line) return twiml(sayLine('en', 'This line is not set up yet. Goodbye.') + '<Hangup/>');

  for (const [k, v] of pending) if (v.until < Date.now()) pending.delete(k);
  const streamToken = randomBytes(18).toString('base64url');
  const callerId = e164(params.To) || '';
  pending.set(streamToken, {
    householdId: line.household_id,
    lang: isLang(line.elder_lang) ? line.elder_lang : 'en',
    lineNumber: callerId, // the Twilio number dialled: the elder's call-back comes from it
    until: Date.now() + LINE.TOKEN_MS,
  });
  const wss = publicUrl(headers, '/api/twilio/stream').replace(/^http/, 'ws');
  console.log('phone line: incoming call, ringing the elder'); // no numbers, no words in logs
  return twiml(
    `<Start><Stream url="${xml(wss)}" track="inbound_track"><Parameter name="t" value="${streamToken}"/></Stream></Start>` +
      `<Dial answerOnBridge="true" timeout="30" callerId="${xml(callerId)}">${xml(line.elder_phone)}</Dial>`,
  );
}

// ---------- Twilio REST (no SDK) -----------------------------------------------

async function twilioRest(path, form) {
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid()}${path}`, {
    method: 'POST',
    headers: {
      authorization: `Basic ${Buffer.from(`${sid()}:${token()}`).toString('base64')}`,
      'content-type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams(form).toString(),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`twilio ${res.status}`);
  return res.json();
}

// ---------- Audio: 8 kHz mu-law -> 16-bit PCM -> WAV ----------------------------

const ULAW = new Int16Array(256);
for (let i = 0; i < 256; i++) {
  const b = ~i & 0xff;
  const exp = (b >> 4) & 7;
  let s = (((b & 0x0f) << 3) + 0x84) << exp;
  s -= 0x84;
  ULAW[i] = b & 0x80 ? -s : s;
}
export const ulawToPcm = (buf) => Int16Array.from(buf, (b) => ULAW[b]);

export function wav16(pcm, rate) {
  const out = Buffer.alloc(44 + pcm.length * 2);
  out.write('RIFF', 0, 'ascii');
  out.writeUInt32LE(36 + pcm.length * 2, 4);
  out.write('WAVEfmt ', 8, 'ascii');
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20); // PCM
  out.writeUInt16LE(1, 22); // mono
  out.writeUInt32LE(rate, 24);
  out.writeUInt32LE(rate * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36, 'ascii');
  out.writeUInt32LE(pcm.length * 2, 40);
  for (let i = 0; i < pcm.length; i++) out.writeInt16LE(pcm[i], 44 + i * 2);
  return out;
}

/** A rolling buffer of the last KEEP_MS of caller audio, plus how much of it was speech. */
export function snippetBuffer(o = LINE) {
  const keep = Math.round((o.KEEP_MS / 1000) * o.RATE);
  let chunks = [];
  let held = 0;
  let heard = 0;
  return {
    push(pcm) {
      chunks.push(pcm);
      held += pcm.length;
      while (held - chunks[0].length >= keep) held -= chunks.shift().length; // older audio is dropped
      let sum = 0;
      for (const s of pcm) sum += s * s;
      if (Math.sqrt(sum / pcm.length) > 500) heard += (pcm.length / o.RATE) * 1000;
    },
    heardMs: () => heard,
    /** The last SNIPPET_MS as WAV (or null); resets the speech counter. */
    snippet() {
      if (!held) return null;
      const want = Math.round((o.SNIPPET_MS / 1000) * o.RATE);
      const all = new Int16Array(held);
      let at = 0;
      for (const c of chunks) all.set(c, (at += c.length) - c.length);
      heard = 0;
      return wav16(all.subarray(Math.max(0, held - want)), o.RATE);
    },
    clear() {
      chunks = [];
      held = 0;
      heard = 0;
    },
  };
}

// ---------- One call: check snippets until a verdict ----------------------------

let sendAlert = async () => ({ status: 503 });
let sendStatus = () => {};
/** router.js hands over guardStatus: the family laptop sees the call being checked. */
export const useStatusSender = (fn) => (sendStatus = fn);
/** router.js hands over its sendAlert (the same family alert path as the app). */
export const useAlertSender = (fn) => (sendAlert = fn);

const sleep = (ms, call) =>
  new Promise((resolve) => {
    const id = setTimeout(resolve, ms);
    call.wake = () => (clearTimeout(id), resolve());
  });

/**
 * @param call { householdId, lang, callSid, buffer, closed }
 * @param deps swappable for tests: { listen, rest, alert, timing }
 */
export async function guardLine(call, deps = {}) {
  const G = { ...LINE, ...deps.timing };
  const listen = deps.listen || listenAudio;
  const rest = deps.rest || twilioRest;
  const alert = deps.alert || ((b) => sendAlert(b));
  const status = deps.status || ((st) => sendStatus(call.householdId, { ...st, of: G.MAX_SNIPPETS, sec: Math.round(G.SNIPPET_MS / 1000), line: 'phone' }));
  status({ phase: 'listening', piece: 0 });
  const t0 = Date.now();
  let notes = '';
  let checks = 0;
  let last = null;
  let wait = G.FIRST_MS;
  while (!call.closed && checks < G.MAX_SNIPPETS && Date.now() - t0 < G.MAX_CALL_MS) {
    await sleep(wait, call);
    wait = G.EVERY_MS;
    if (call.closed) break;
    if (call.buffer.heardMs() < G.MIN_HEARD_MS) continue;
    const wav = call.buffer.snippet();
    if (!wav) continue;
    checks++;
    status({ phase: 'checking', piece: checks });
    let r;
    try {
      r = await listen({ audio: wav, params: { mode: 'callguard', lang: call.lang, ctx: notes } });
    } catch {
      continue;
    }
    if (r.status !== 200) continue;
    const v = r.body;
    if (v.clarity !== 'clear') continue;
    if (v.summary) notes = v.summary; // the only thing kept between snippets
    last = v;
    if (v.risk === 'scam') break;
  }
  call.buffer.clear(); // nothing of the call is kept once checking ends
  console.log(`phone line: ${checks} snippet(s) checked, verdict ${last?.risk || 'none'}`);
  if (!last || last.risk !== 'scam' || call.closed) {
    status({ phase: 'ended', piece: checks, risk: last?.risk });
    return { checks, risk: last?.risk || null, acted: false };
  }
  status({ phase: 'scam', piece: checks, risk: 'scam' });

  // 1. The caller hears the polite goodbye (fixed words, their language) and the call ends.
  const callerLang = isLang(last.caller_language) ? last.caller_language : call.lang;
  const elderLang = isLang(last.reply_language) ? last.reply_language : call.lang;
  await rest(`/Calls/${call.callSid}.json`, {
    Twiml: `<Response>${sayLine(callerLang, fixed(callerLang, 'guardToCaller'))}<Hangup/></Response>`,
  }).catch((e) => console.warn('phone line: could not end the call', e.message));

  // 2. The family: scam type and a one-line summary, never the words.
  const verdict = {
    risk: 'scam',
    scam_type: last.scam_type,
    reason: last.reason,
    summary: `Blocked on the Second Voice phone line${last.caller_claims ? ` (caller: ${last.caller_claims})` : ''}. ${last.summary || ''}`.trim(),
  };
  await alert({ device: { id: null, household_id: call.householdId }, body: { verdict, transcript: '', language: elderLang, live: true } }).catch(() => {});

  // 3. The elder: their phone rings once more with the reason, in their language.
  if (call.elderPhone && call.from) {
    const said = SAY_LANGS.has(elderLang) && last.spoken_reply ? last.spoken_reply : t('en', 'guardHangUp');
    await rest('/Calls.json', {
      To: call.elderPhone,
      From: call.from,
      Twiml: `<Response><Pause length="1"/>${sayLine(elderLang, said)}<Pause length="1"/>${sayLine(elderLang, said)}</Response>`,
    }).catch((e) => console.warn('phone line: could not call the elder back', e.message));
  }
  return { checks, risk: 'scam', acted: true };
}

// ---------- The audio stream: a minimal WebSocket server (no dependency) --------

/** Read client frames (always masked) from a growing buffer. */
export function readFrames(buf) {
  const frames = [];
  let at = 0;
  while (buf.length - at >= 2) {
    const fin = buf[at] & 0x80;
    const op = buf[at] & 0x0f;
    const masked = buf[at + 1] & 0x80;
    let len = buf[at + 1] & 0x7f;
    let p = at + 2;
    if (len === 126) {
      if (buf.length < p + 2) break;
      len = buf.readUInt16BE(p);
      p += 2;
    } else if (len === 127) {
      if (buf.length < p + 8) break;
      len = Number(buf.readBigUInt64BE(p));
      p += 8;
    }
    if (len > 1 << 20) return { frames, rest: Buffer.alloc(0), bad: true };
    const mask = masked ? buf.subarray(p, p + 4) : null;
    if (masked) p += 4;
    if (buf.length < p + len) break;
    const data = Buffer.from(buf.subarray(p, p + len));
    if (mask) for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
    frames.push({ fin: Boolean(fin), op, data });
    at = p + len;
  }
  return { frames, rest: buf.subarray(at) };
}

const frame = (op, data = Buffer.alloc(0)) => {
  if (data.length > 125) data = data.subarray(0, 125);
  return Buffer.concat([Buffer.from([0x80 | op, data.length]), data]);
};

/** server.on('upgrade'): accept only /api/twilio/stream; everything else is closed. */
export function handleUpgrade(req, socket) {
  let path = '';
  try {
    path = new URL(req.url, 'http://x').pathname;
  } catch {
    /* bad url */
  }
  const keyHeader = req.headers['sec-websocket-key'];
  if (path !== '/api/twilio/stream' || !keyHeader || !twilioReady()) {
    socket.end('HTTP/1.1 404 Not Found\r\n\r\n');
    return;
  }
  const accept = createHash('sha1').update(`${keyHeader}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.setNoDelay?.(true);

  let pendingBytes = Buffer.alloc(0);
  let text = [];
  let call = null;
  const unauthorised = setTimeout(() => !call && socket.destroy(), 15000);
  const close = () => {
    clearTimeout(unauthorised);
    if (call && !call.closed) {
      call.closed = true;
      call.buffer.clear();
      call.wake?.();
    }
  };
  socket.on('close', close);
  socket.on('error', close);
  socket.on('data', (chunk) => {
    pendingBytes = Buffer.concat([pendingBytes, chunk]);
    const { frames, rest, bad } = readFrames(pendingBytes);
    pendingBytes = rest;
    if (bad) return socket.destroy();
    for (const f of frames) {
      if (f.op === 8) {
        socket.end(frame(8));
        return close();
      }
      if (f.op === 9) socket.write(frame(10, f.data));
      if (f.op !== 1 && f.op !== 0) continue;
      text.push(f.data);
      if (!f.fin) continue;
      let msg;
      try {
        msg = JSON.parse(Buffer.concat(text).toString('utf8'));
      } catch {
        msg = null;
      }
      text = [];
      if (msg) onMessage(msg);
    }
  });

  function onMessage(msg) {
    if (msg.event === 'start' && !call) {
      const tk = msg.start?.customParameters?.t;
      const p = tk && pending.get(tk);
      if (!p || p.until < Date.now()) return socket.destroy();
      pending.delete(tk);
      clearTimeout(unauthorised);
      const line = lineRow();
      call = {
        householdId: p.householdId,
        lang: p.lang,
        callSid: String(msg.start.callSid || ''),
        elderPhone: line?.household_id === p.householdId ? line.elder_phone : '',
        from: p.lineNumber,
        buffer: snippetBuffer(),
        closed: false,
      };
      guardLine(call).catch((e) => console.warn('phone line:', e.message));
    } else if (msg.event === 'media' && call && !call.closed) {
      if (msg.media?.track && msg.media.track !== 'inbound') return; // only the caller's voice
      call.buffer.push(ulawToPcm(Buffer.from(String(msg.media?.payload || ''), 'base64')));
    } else if (msg.event === 'stop') {
      close();
    }
  }
}
