// Vercel serverless entry. Logic lives in server/transcribe.js (also used by `npm run dev`).
import { transcribe } from '../server/transcribe.js';
import { limited } from './_limit.js';

export default limited('ai', async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });
  const out = await transcribe(req.body);
  return res.status(out.status).json(out.body);
});
