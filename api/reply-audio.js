// Vercel serverless entry. Logic lives in server/replies.js (also used by `npm run dev`).
import { replyAudio } from '../server/replies.js';
import { limited } from './_limit.js';

export default limited('default', async (req, res) => {
  if (req.method !== 'GET') return res.status(405).json({ error: 'method_not_allowed' });
  const out = await replyAudio(new URLSearchParams(req.query));
  if (!out.audio) return res.status(out.status).json(out.body);
  res.setHeader('content-type', out.type);
  res.setHeader('cache-control', 'no-store');
  return res.status(200).send(out.audio);
});
