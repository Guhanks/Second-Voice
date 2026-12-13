// The elder's phone: paired by a code from the Family app, then it knows its
// language and family, sends alerts and check-ins, and hears family replies.
import { api, audioUrl, liveEvents, store } from './http.js';

const TOKEN = 'sv.device.token';
const PROFILE = 'sv.device.profile';

export const deviceToken = () => store.get(TOKEN);
export const cachedProfile = () => store.getJson(PROFILE);
export const isPaired = () => Boolean(deviceToken());

const call = (path, opts = {}) => api(path, { ...opts, token: deviceToken() });

/** Exchange the code from the QR for a device token; returns the profile. */
export async function pairWithCode(code) {
  const out = await api('/api/device/pair', { method: 'POST', body: { code, label: navigator.userAgent.slice(0, 40) } });
  store.set(TOKEN, out.token);
  store.setJson(PROFILE, out.profile);
  return out.profile;
}

export function unpair() {
  store.set(TOKEN, null);
  store.set(PROFILE, null);
}

/** Fresh profile from the server; falls back to the cached one offline. */
export async function loadProfile() {
  if (!deviceToken()) return null;
  try {
    const p = await call('/api/device/profile');
    store.setJson(PROFILE, p);
    return p;
  } catch (err) {
    if (err.status === 401) {
      unpair(); // the family removed this phone
      return null;
    }
    return cachedProfile();
  }
}

export const deviceApi = {
  answerCall: (id, answer) => call('/api/device/call/answer', { method: 'POST', body: { id, answer } }),
  guardStatus: (status) => call('/api/device/guard-status', { method: 'POST', body: status }).catch(() => {}),
  endCall: (id, decline = false) => call('/api/device/call/end', { method: 'POST', body: { id, decline } }).catch(() => {}),
  checkin: (body) => call('/api/device/checkin', { method: 'POST', body }),
  /** Anonymous metrics: verdict, language, timing. Fire-and-forget. */
  reportCheck: (body) => call('/api/device/check', { method: 'POST', body }).catch(() => {}),
  /** Golden hour: a code, PIN or app had already gone to the caller. Anonymous, fire-and-forget. */
  reportAtRisk: (body) => call('/api/device/at-risk', { method: 'POST', body }).catch(() => {}),
  nextStory: (lang, after) =>
    api(`/api/stories/next?lang=${encodeURIComponent(lang)}${after ? `&after=${encodeURIComponent(after)}` : ''}`, { timeoutMs: 45000 }),
  /** The family's recorded voice as an object URL (revoke when done), or null. */
  voiceAudio: (opts) => audioUrl('/api/device/voice', deviceToken(), opts),
  live: (handlers) => liveEvents('/api/device/events', handlers, deviceToken),
  health: () => api('/api/health', { timeoutMs: 5000 }),
};
