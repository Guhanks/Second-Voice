// Vercel serverless entry. Logic lives in server/analyze.js (also used by `npm run dev`).
import { analyze } from '../server/analyze.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });
  const out = await analyze(req.body);
  return res.status(out.status).json(out.body);
}
