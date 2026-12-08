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
  live: (handlers) => liveEvents(`/api/partner/events?token=${encodeURIComponent(partnerToken() || '')}`, handlers),
};

export const ORG_KINDS = {
  bank: 'Bank',
  insurer: 'Insurer',
  care: 'Care home / senior living',
  ngo: 'NGO',
  rwa: 'Resident association',
};
