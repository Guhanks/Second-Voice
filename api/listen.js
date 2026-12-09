// Vercel serverless entry. Logic lives in server/listen.js (also used by `npm run dev`
// and the Docker server). The body is raw WAV, so body parsing is turned off.
import { listen, MAX_AUDIO_BYTES } from '../server/listen.js';
import { readBody } from '../server/router.js';
import { limited } from './_limit.js';

export const config = { api: { bodyParser: false } };

export default limited('ai', async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });
  let audio;
  try {
    audio = Buffer.isBuffer(req.body) ? req.body : await readBody(req, MAX_AUDIO_BYTES);
  } catch {
    return res.status(413).json({ error: 'too_large' });
  }
  const params = new URL(req.url, 'http://localhost').searchParams;
  const out = await listen({ audio, params });
  return res.status(out.status).json(out.body);
});
