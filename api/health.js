// Vercel serverless entry: which optional keys are configured (never their values).
import { health } from '../server/router.js';

export default function handler(req, res) {
  const out = health();
  return res.status(out.status).json(out.body);
}
