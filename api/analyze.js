// Vercel serverless entry. Logic lives in server/analyze.js (also used by `npm run dev`).
import { analyze } from '../server/analyze.js';
import { limited } from './_limit.js';

export default limited('ai', async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });
  const out = await analyze(req.body);
  return res.status(out.status).json(out.body);
});
