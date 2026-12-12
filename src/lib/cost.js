// What one Gemini answer would cost on Google's paid tier, in rupees. Shared by the
// server's tech trace and the phone's "How Second Voice decided". Same prices as
// scripts/eval.mjs (the rate that applies from 1 Jan 2027), at ₹90 per US$.

export const PRICE_USD = {
  'gemini-3.6-flash': { in: 1.5, out: 7.5 },
  'gemini-3.8-flash': { in: 1.5, out: 7.5 },
  'gemini-3.5-flash-lite': { in: 0.3, out: 2.5 },
};
export const INR_PER_USD = 90;

/** @returns {number|null} rupees, or null when the model or token counts are unknown */
export function costInr(model, tokens) {
  const p = PRICE_USD[model];
  if (!p || !tokens || !Number.isFinite(tokens.in) || !Number.isFinite(tokens.out)) return null;
  return ((tokens.in * p.in + tokens.out * p.out) / 1e6) * INR_PER_USD;
}
