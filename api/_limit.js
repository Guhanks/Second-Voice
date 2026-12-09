// Per-IP limits for the Vercel functions (the same ones as the Node server: server/limits.js).
// Files starting with "_" are not routes on Vercel. Vercel replaces X-Forwarded-For
// with the caller's real address, so its first entry is trustworthy here.
// Counters live per function instance: a speed bump, not a hard quota.
import { admit } from '../server/limits.js';

export const limited = (kind, handler) => async (req, res) => {
  const ip = String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || '?').split(',')[0].trim();
  const gate = admit(ip, kind);
  if (gate.error) return res.status(gate.error.status).json(gate.error.body);
  try {
    return await handler(req, res);
  } finally {
    gate.release();
  }
};
