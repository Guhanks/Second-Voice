// The Partner console's side of the API (banks, insurers, care homes, NGOs, RWAs).
import { api, liveEvents, store } from './http.js';

const TOKEN = 'sv.partner.token';

export const partnerToken = () => store.get(TOKEN);
export const setPartnerToken = (t) => store.set(TOKEN, t);
export const partnerSignOut = () => store.set(TOKEN, null);

const call = (path, opts = {}) => api(path, { ...opts, token: partnerToken() });

export const partnerApi = {
  createOrg: (body) => api('/api/partner/org', { method: 'POST', body }),
  demo: () => api('/api/partner/demo', { method: 'POST', body: {}, timeoutMs: 30000 }),
  describeCode: (code) => api(`/api/partner/code/${encodeURIComponent(code)}`),
  overview: () => call('/api/partner/overview'),
  radar: () => call('/api/partner/radar'),
  roster: () => call('/api/partner/roster'),
  report: () => call('/api/partner/report'),
  enroll: () => call('/api/partner/enroll'),
  newEnroll: () => call('/api/partner/enroll', { method: 'POST' }),
  numbers: () => call('/api/partner/numbers'),
  checkNumber: (number) => call(`/api/partner/numbers/check?n=${encodeURIComponent(number)}`),
  /** Speak a fixed warning about this scam type on every enrolled elder's phone. */
  warn: (scamType) => call('/api/partner/warn', { method: 'POST', body: { scamType } }),
  live: (handlers) => liveEvents('/api/partner/events', handlers, partnerToken),
  // Feature-phone helpline simulator (/ivr), demo partners only.
  ivrCallers: () => call('/api/partner/ivr/callers'),
  ivrCheck: (body) => call('/api/partner/ivr/check', { method: 'POST', body }).catch(() => {}),
  ivrAtRisk: (body) => call('/api/partner/ivr/at-risk', { method: 'POST', body }).catch(() => {}),
  ivrAlert: (body) => call('/api/partner/ivr/alert', { method: 'POST', body, timeoutMs: 20000 }),
};

export const ORG_KINDS = {
  bank: 'Bank',
  insurer: 'Insurer',
  care: 'Care home / senior living',
  ngo: 'NGO',
  rwa: 'Resident association',
};
