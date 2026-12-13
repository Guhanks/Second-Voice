// The Family app's side of the API: sign-in token, household, alerts, push.
import { api, audioUrl, liveEvents, store } from './http.js';

const TOKEN = 'sv.family.token';

export const familyToken = () => store.get(TOKEN);
export const setFamilyToken = (t) => store.set(TOKEN, t);
export const signOut = () => store.set(TOKEN, null);

/**
 * Sign out of this phone: stop its alert notifications first (otherwise the
 * phone would keep getting this family's alerts), then forget the token.
 */
export async function signOutFully() {
  try {
    const reg = pushSupported() ? await navigator.serviceWorker.getRegistration() : null;
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      await call('/api/family/push', { method: 'DELETE', body: { endpoint: sub.endpoint }, timeoutMs: 5000 }).catch(() => {});
      await sub.unsubscribe().catch(() => {});
    }
  } catch {
    /* offline or no service worker: still sign out */
  }
  signOut();
}

const call = (path, opts = {}) => api(path, { ...opts, token: familyToken() });

export const familyApi = {
  callLink: (screen = true) => call('/api/family/call-link', { method: 'POST', body: { screen } }),
  phoneLine: () => call('/api/family/phone-line'),
  setPhoneLine: (body) => call('/api/family/phone-line', { method: 'POST', body }),
  clearPhoneLine: () => call('/api/family/phone-line', { method: 'DELETE' }),
  createHousehold: (body) => api('/api/family/household', { method: 'POST', body }),
  join: (body) => api('/api/family/join', { method: 'POST', body }),
  demo: (orgCode) => api('/api/family/demo', { method: 'POST', body: orgCode ? { orgCode } : {} }),
  /** Opened from a partner's enrollment link: who is offering Second Voice. */
  partner: (code) => api(`/api/partner/code/${encodeURIComponent(code)}`),
  state: () => call('/api/family/state'),
  update: (body) => call('/api/family/household', { method: 'PATCH', body }),
  pairCode: () => call('/api/family/pair-code', { method: 'POST' }),
  invite: () => call('/api/family/invite', { method: 'POST' }),
  removeDevice: (id) => call(`/api/family/devices/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  alert: (id) => call(`/api/family/alerts/${encodeURIComponent(id)}`),
  mark: (id, status) => call(`/api/family/alerts/${encodeURIComponent(id)}/${status}`, { method: 'POST' }),
  reply: (id, text) => call(id ? `/api/family/alerts/${encodeURIComponent(id)}/reply` : '/api/family/reply', { method: 'POST', body: { text } }),
  report: (id) => call(`/api/family/alerts/${encodeURIComponent(id)}/report`),
  /** Scam Number Network: flag the number that called, or check one. */
  reportNumber: (number, scamType) => call('/api/family/numbers', { method: 'POST', body: { number, scamType } }),
  checkNumber: (number) => call(`/api/family/numbers/check?n=${encodeURIComponent(number)}`),
  uploadVoice: (blob) => call('/api/family/voice', { method: 'PUT', raw: blob, type: blob.type.split(';')[0], timeoutMs: 30000 }),
  deleteVoice: () => call('/api/family/voice', { method: 'DELETE' }),
  /** The recorded voice message as an object URL (revoke when done), or null. */
  voiceAudio: () => audioUrl('/api/family/voice', familyToken()),
  /** "Delete everything": the household and all its data, for every member. */
  deleteHousehold: () => call('/api/family/household', { method: 'DELETE', body: { confirm: true } }),
  testPush: () => call('/api/family/push/test', { method: 'POST' }),
  health: () => api('/api/health'),
  live: (handlers) => liveEvents('/api/family/events', handlers, familyToken),
};

// ---------- Push notifications ----------------------------------------------------

export const pushSupported = () =>
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/** iPhone/iPad: Web Push only works from the Home Screen app (iOS 16.4+). */
export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
export const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;

function urlBase64ToUint8Array(base64) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

export async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return null;
  try {
    return await navigator.serviceWorker.register('/sw.js');
  } catch {
    return null;
  }
}

/** Ask permission and subscribe this phone for alerts. Returns 'on' | 'denied' | 'unsupported' | 'error'. */
export async function enablePush() {
  if (!pushSupported()) return 'unsupported';
  const reg = (await registerServiceWorker()) || (await navigator.serviceWorker.ready);
  if (!reg) return 'error';
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return 'denied';
  try {
    const { publicKey } = await api('/api/push/key');
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) });
    await call('/api/family/push', { method: 'POST', body: sub.toJSON() });
    return 'on';
  } catch {
    return 'error';
  }
}
