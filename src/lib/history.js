// Past checks, for the family dashboard. Stored on this device only.
// Privacy: the elder's words (the transcript) are never stored, only the
// verdict, the scam type and the model's one-line summary.

const KEY = 'second-voice.history';
const MAX = 200;

export function loadHistory() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function store(list) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
  } catch {
    /* storage blocked: the dashboard just stays empty */
  }
}

/** Add a finished check (newest first). Returns its id. */
export function addCheck(verdict, { lang, demo = false } = {}) {
  const entry = {
    id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    at: Date.now(),
    risk: verdict.risk,
    scamType: verdict.scam_type || 'other',
    summary: verdict.summary || '',
    reason: verdict.reason || '',
    lang,
    source: verdict.source || '',
    demo,
    alerted: false,
  };
  store([entry, ...loadHistory()]);
  return entry.id;
}

export function updateCheck(id, patch) {
  store(loadHistory().map((e) => (e.id === id ? { ...e, ...patch } : e)));
}

export function clearHistory() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

/** Numbers for the dashboard tiles and the by-type chart. */
export function summarise(list, now = Date.now()) {
  const month = list.filter((e) => now - e.at < 30 * 24 * 3600 * 1000);
  const byType = {};
  for (const e of list) {
    if (e.risk === 'safe') continue;
    byType[e.scamType] = (byType[e.scamType] || 0) + 1;
  }
  return {
    total: list.length,
    scams: list.filter((e) => e.risk === 'scam').length,
    suspicious: list.filter((e) => e.risk === 'suspicious').length,
    safe: list.filter((e) => e.risk === 'safe').length,
    alerted: list.filter((e) => e.alerted).length,
    month: month.length,
    byType: Object.entries(byType).sort((a, b) => b[1] - a[1]),
  };
}

export const SCAM_TYPE_LABEL = {
  digital_arrest: 'Digital arrest',
  fake_authority: 'Fake police / officer',
  parcel_drugs: 'Parcel with drugs',
  fake_kyc: 'Bank KYC / account blocked',
  electricity_disconnection: 'Electricity cut-off',
  otp_upi_pin: 'OTP / UPI PIN',
  remote_access_app: 'Screen-sharing app',
  lottery_prize: 'Lottery / prize',
  refund_cashback: 'Refund / cashback',
  relative_in_trouble: 'Relative in trouble',
  investment_or_job: 'Investment / job offer',
  other: 'Other',
  unclear: '“Be careful” calls (type not clear)',
  none: 'Not a scam',
};
