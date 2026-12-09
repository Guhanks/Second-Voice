// Vercel serverless entry. Logic lives in server/tts.js (also used by `npm run dev`).
import { tts } from '../server/tts.js';
import { limited } from './_limit.js';

export default limited('ai', async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });
  const out = await tts(req.body);
  if (out.audio) {
    res.setHeader('content-type', out.type);
    res.setHeader('cache-control', 'no-store');
    return res.status(200).send(out.audio);
  }
  return res.status(out.status).json(out.body);
});
