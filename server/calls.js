// Protected calls (demo of "Second Voice carries the call from the first ring").
//
// In the real product a telephony provider forwards the elder's unknown callers to a
// Second Voice number, and the call reaches the elder through the Second Voice app,
// so Call Guard hears it from the first second: nothing to merge, no hold, no tap.
//
// The demo does the same between two browsers, with no phone number: the "caller"
// opens /call?c=CODE (a link the family makes), the elder's paired phone rings in the
// app, and the two talk over WebRTC (audio goes phone to phone, never through here).
// This server only passes the two connection descriptions between them (signalling)
// and the call's state. Nothing about the call is stored: it lives in memory and is
// forgotten after 30 minutes.
import { randomBytes, randomInt } from 'node:crypto';
import { HttpError } from './households.js';
import { publish } from './live.js';

const LINK_TTL_MS = 24 * 3600000;
const CALL_TTL_MS = 30 * 60000;
const RING_MS = 45000; // not answered by then: missed
const MAX_SDP = 20000;

const links = new Map(); // code -> { householdId, until }
const calls = new Map(); // id -> { householdId, offer, answer, status, from, at }

const sweep = () => {
  const t = Date.now();
  for (const [k, v] of links) if (v.until < t) links.delete(k);
  for (const [k, v] of calls) {
    if (v.at + CALL_TTL_MS < t) calls.delete(k);
    else if (v.status === 'ringing' && v.at + RING_MS < t) end(k, 'missed');
  }
};

/** The family makes a caller link for their own elder (one per household, renewed). */
/** body.screen === false: ring the elder straight away (no screening first). */
export function createCallLink(member, body = {}) {
  sweep();
  for (const [k, v] of links) if (v.householdId === member.household_id) links.delete(k);
  let code;
  do code = String(randomInt(100000, 1000000));
  while (links.has(code));
  const screen = body?.screen !== false;
  links.set(code, { householdId: member.household_id, until: Date.now() + LINK_TTL_MS, screen });
  return { code, expiresInHours: 24, screen };
}

const sdpOk = (s) => typeof s === 'string' && s.startsWith('v=0') && s.length <= MAX_SDP;

/** The caller dials: the elder's phones ring (through their live event stream). */
export function ring(body) {
  sweep();
  const link = links.get(String(body?.code || '').trim());
  if (!link) throw new HttpError(404, 'link_expired');
  if (!sdpOk(body?.offer)) throw new HttpError(400, 'bad_offer');
  const from = String(body?.from || '').replace(/[^\p{L}\p{N} +().-]/gu, '').trim().slice(0, 40) || 'Unknown number';
  const id = randomBytes(16).toString('hex'); // also the caller's secret for this call
  calls.set(id, { householdId: link.householdId, offer: body.offer, answer: null, status: 'ringing', from, at: Date.now() });
  const phones = publish('device', link.householdId, 'call', { id, offer: body.offer, from, screen: link.screen !== false });
  if (!phones) {
    end(id, 'unreachable');
    throw new HttpError(409, 'elder_offline');
  }
  return { status: 201, body: { id } };
}

/** The caller waits for the answer (polls about once a second). */
export function callState(id) {
  sweep();
  const c = calls.get(String(id || ''));
  if (!c) return { status: 'ended', answer: null };
  return { status: c.status, answer: c.answer };
}

/** The elder's phone picked up. */
export function answerCall(device, body) {
  const c = calls.get(String(body?.id || ''));
  if (!c || c.householdId !== device.household_id) throw new HttpError(404, 'no_call');
  if (c.status !== 'ringing') throw new HttpError(409, 'not_ringing');
  if (!sdpOk(body?.answer)) throw new HttpError(400, 'bad_answer');
  c.answer = body.answer;
  c.status = 'answered';
  publish('device', c.householdId, 'call-taken', { id: body.id }); // the household's other phones stop ringing
  return { ok: true };
}

function end(id, status = 'ended') {
  const c = calls.get(id);
  if (!c || c.status === 'ended' || c.status === 'declined' || c.status === 'missed') return;
  c.status = status;
  c.offer = null;
  c.answer = null;
  publish('device', c.householdId, 'call-end', { id, status });
}

/** Either side hangs up (the caller with the call id, the elder's phone signed in). */
export function hangUp(body, device = null) {
  const id = String(body?.id || '');
  const c = calls.get(id);
  if (!c) return { ok: true };
  if (device && c.householdId !== device.household_id) throw new HttpError(404, 'no_call');
  end(id, device && body?.decline && c.status === 'ringing' ? 'declined' : 'ended');
  return { ok: true };
}

export function resetCallsForTests() {
  links.clear();
  calls.clear();
}
