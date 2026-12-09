// Vercel serverless entry. Logic lives in server/alert.js (also used by `npm run dev`).
import { alert } from '../server/alert.js';
import { limited } from './_limit.js';

export default limited('report', async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });
  const out = await alert(req.body);
  return res.status(out.status).json(out.body);
});
