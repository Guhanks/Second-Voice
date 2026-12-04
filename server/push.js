// Free phone notifications to the Family app (standard Web Push; no Telegram,
// no WhatsApp API, no SMS cost). The VAPID key pair that identifies this server
// is generated on first start and kept in the database, so nothing needs to be
// configured; set VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY to pin your own.
// Note: on iPhone, Web Push works only after the Family app is added to the
// Home Screen (iOS 16.4+). Android Chrome works straight from the browser.
import { generateVAPIDKeys, sendNotification, setVapidDetails } from 'web-push';
import { getDb, kvGet, kvSet, now } from './db.js';
import { HttpError } from './households.js';

let keys = null;

export function vapidKeys() {
  if (keys) return keys;
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    keys = { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
  } else {
    const saved = kvGet('vapid');
    keys = saved ? JSON.parse(saved) : generateVAPIDKeys();
    if (!saved) kvSet('vapid', JSON.stringify(keys));
  }
  setVapidDetails(process.env.VAPID_SUBJECT || 'https://github.com/Guhanks/Second-Voice', keys.publicKey, keys.privateKey);
  return keys;
}

/** Save a member's browser push subscription. */
export function subscribe(member, sub) {
  if (!sub || typeof sub.endpoint !== 'string' || !/^https:\/\//.test(sub.endpoint) || !sub.keys?.p256dh || !sub.keys?.auth)
    throw new HttpError(400, 'bad_subscription');
  const clean = { endpoint: sub.endpoint.slice(0, 1000), keys: { p256dh: String(sub.keys.p256dh), auth: String(sub.keys.auth) } };
  getDb()
    .prepare(
      `INSERT INTO push_subs (endpoint, member_id, sub_json, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET member_id = excluded.member_id, sub_json = excluded.sub_json`,
    )
    .run(clean.endpoint, member.id, JSON.stringify(clean), now());
  return { ok: true };
}

export function unsubscribe(member, endpoint) {
  getDb().prepare('DELETE FROM push_subs WHERE endpoint = ? AND member_id = ?').run(String(endpoint || ''), member.id);
  return { ok: true };
}

/**
 * Notify family members. `payload` = { title, body, url, tag }.
 * Returns how many notifications were accepted by the push services.
 * Subscriptions the push service says are gone (404/410) are deleted.
 */
export async function notify({ householdId, memberIds = null, payload }) {
  vapidKeys();
  const db = getDb();
  const subs = db
    .prepare('SELECT p.endpoint, p.sub_json, p.member_id FROM push_subs p JOIN members m ON m.id = p.member_id WHERE m.household_id = ?')
    .all(householdId)
    .filter((s) => !memberIds || memberIds.includes(s.member_id));
  const body = JSON.stringify(payload);
  const results = await Promise.allSettled(
    subs.map((s) => sendNotification(JSON.parse(s.sub_json), body, { TTL: 6 * 3600, urgency: 'high', timeout: 8000 })),
  );
  let sent = 0;
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') sent++;
    else if ([404, 410].includes(r.reason?.statusCode)) db.prepare('DELETE FROM push_subs WHERE endpoint = ?').run(subs[i].endpoint);
    else console.warn('push failed', r.reason?.statusCode || r.reason?.message);
  });
  return { sent, subscriptions: subs.length };
}
