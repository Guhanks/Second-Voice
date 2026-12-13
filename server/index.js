// Production server (what `docker compose up` runs): serves the built app from
// dist/ and the /api routes. Node built-ins only, no runtime dependencies.
// Starts and shows the main screen with no .env; features needing a key report "not set".
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveApi, startHousekeeping } from './router.js';
import { getDb } from './db.js';
import { vapidKeys } from './push.js';
import { geminiKeys } from './keys.js';
import { handleUpgrade } from './phoneLine.js';
import { restoreBackup, startBackups } from './backup.js';

const PORT = Number(process.env.PORT) || 3000;
const DIST = path.resolve(fileURLToPath(new URL('../dist', import.meta.url)));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.wav': 'audio/wav',
};

// Sent with every response. The app loads nothing from other sites except the two
// theme fonts (Google Fonts: Playfair, Poppins). Scripts, styles,
// images and API calls are all same-origin. 'blob:' scripts = the microphone's
// AudioWorklet; 'unsafe-inline' styles = React style props.
export const CSP = [
  "default-src 'self'",
  "script-src 'self' blob:",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' data: blob:",
  "media-src 'self' data: blob:",
  "connect-src 'self'",
  "font-src 'self' data: https://fonts.gstatic.com",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');
export const SECURITY_HEADERS = {
  'content-security-policy': CSP,
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'cross-origin-opener-policy': 'same-origin',
  'permissions-policy': 'microphone=(self), camera=(), geolocation=(), payment=(), usb=()',
};

function send(res, status, body, headers = {}) {
  res.writeHead(status, headers);
  res.end(body);
}

async function serveStatic(pathname, res) {
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    return send(res, 400, 'Bad request');
  }
  const file = path.resolve(DIST, `.${rel}`);
  if (file !== DIST && !file.startsWith(DIST + path.sep)) return send(res, 403, 'Forbidden'); // no path traversal
  try {
    const data = await readFile(file);
    const ext = path.extname(file).toLowerCase();
    const immutable = rel.startsWith('/assets/'); // hashed file names from Vite
    return send(res, 200, data, {
      'content-type': MIME[ext] || 'application/octet-stream',
      'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
  } catch {
    // A missing file (an asset, or anything with an extension) is a real 404.
    if (rel.startsWith('/assets/') || path.extname(rel)) return send(res, 404, 'Not found');
    // Single-page app: other unknown paths get index.html.
    const index = await readFile(path.join(DIST, 'index.html'));
    return send(res, 200, index, { 'content-type': MIME['.html'], 'cache-control': 'no-cache' });
  }
}

async function handle(req, res) {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
  // Behind Render or a tunnel the page is HTTPS: tell browsers to stay on it.
  if (req.headers['x-forwarded-proto'] === 'https') res.setHeader('strict-transport-security', 'max-age=15552000');
  let url;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch {
    return send(res, 400, 'Bad request'); // e.g. "GET //[" must not crash the server
  }
  const { pathname } = url;
  try {
    if (pathname.startsWith('/api/')) return await serveApi(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
    return await serveStatic(pathname, res);
  } catch (err) {
    if (err.status === 413) return send(res, 413, JSON.stringify({ error: 'too_large' }), { 'content-type': 'application/json' });
    console.error(err);
    return send(res, 500, JSON.stringify({ error: 'internal' }), { 'content-type': 'application/json' });
  }
}

const server = http.createServer((req, res) => {
  // Last line of defence: no request can take the process down.
  handle(req, res).catch((err) => {
    console.error(err);
    if (!res.headersSent) send(res, 500, 'Internal error');
    else res.destroy();
  });
});

// WebSocket: only Twilio's audio stream for the real phone line (phoneLine.js).
server.on('upgrade', handleUpgrade);

getDb(); // create the database and tables on first start
// A wiped disk (Render's free plan, after a deploy or a sleep): families, paired
// phones and alerts come back from the last copy before anyone is served.
await restoreBackup();
vapidKeys(); // create the push-notification keys on first start (or keep the restored ones)
startBackups();
startHousekeeping(); // delete data past the retention window

server.listen(PORT, '0.0.0.0', () => {
  const on = (v) => (process.env[v] ? 'set' : 'not set');
  console.log(`Second Voice running on http://localhost:${PORT}`);
  console.log(`  GEMINI_API_KEY(S): ${geminiKeys().length} key(s)  (none = offline keyword check, phone voice only)`);
  console.log(`  GROQ_API_KEY: ${on('GROQ_API_KEY')}  (fallback when every Gemini key is used up: Whisper + gpt-oss)`);
  console.log(`  TELEGRAM_BOT_TOKEN: ${on('TELEGRAM_BOT_TOKEN')}  (not set = WhatsApp/SMS link fallback)`);
});
