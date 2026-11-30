// Production server (what `docker compose up` runs): serves the built app from
// dist/ and the /api routes. Node built-ins only, no runtime dependencies.
// Starts and shows the main screen with no .env; features needing a key report "not set".
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { routeApi } from './router.js';

const PORT = Number(process.env.PORT) || 3000;
const DIST = path.resolve(fileURLToPath(new URL('../dist', import.meta.url)));
const MAX_BODY = 3 * 1024 * 1024; // /api/transcribe carries up to ~2 MB of base64 audio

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

function send(res, status, body, headers = {}) {
  res.writeHead(status, headers);
  res.end(body);
}

async function readJson(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw Object.assign(new Error('too large'), { status: 413 });
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    return null; // handlers reject invalid input with a 400
  }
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
  let pathname, searchParams;
  try {
    ({ pathname, searchParams } = new URL(req.url, 'http://localhost'));
  } catch {
    return send(res, 400, 'Bad request'); // e.g. "GET //[" must not crash the server
  }
  try {
    if (pathname.startsWith('/api/')) {
      const body = req.method === 'POST' ? await readJson(req) : null;
      const out = await routeApi(req.method, pathname, body, searchParams);
      if (out.audio) return send(res, out.status, out.audio, { 'content-type': out.type, 'cache-control': 'no-store' });
      return send(res, out.status, JSON.stringify(out.body), { 'content-type': 'application/json' });
    }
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

server.listen(PORT, '0.0.0.0', () => {
  const on = (v) => (process.env[v] ? 'set' : 'not set');
  console.log(`Second Voice running on http://localhost:${PORT}`);
  console.log(`  GEMINI_API_KEY: ${on('GEMINI_API_KEY')}  (not set = offline keyword check, phone voice only)`);
  console.log(`  TELEGRAM_BOT_TOKEN: ${on('TELEGRAM_BOT_TOKEN')}  (not set = WhatsApp/SMS link fallback)`);
});
