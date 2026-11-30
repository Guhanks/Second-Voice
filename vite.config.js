import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// `npm run dev` serves /api/* through the same router as the production server
// (server/index.js, used by Docker). Secrets from .env stay server-side: only
// VITE_-prefixed variables are ever exposed to the browser bundle.
function devApi() {
  return {
    name: 'second-voice-dev-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const { pathname, searchParams } = new URL(req.url, 'http://localhost');
        if (!pathname.startsWith('/api/')) return next();
        let body = null;
        if (req.method === 'POST') {
          let raw = '';
          for await (const chunk of req) raw += chunk;
          try {
            body = JSON.parse(raw || '{}');
          } catch {
            /* handled as invalid input */
          }
        }
        try {
          const { routeApi } = await server.ssrLoadModule('/server/router.js');
          const out = await routeApi(req.method, pathname, body, searchParams);
          res.statusCode = out.status;
          if (out.audio) {
            res.setHeader('content-type', out.type);
            return res.end(out.audio);
          }
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify(out.body));
        } catch (err) {
          console.error(err);
          res.statusCode = 500;
          res.end(JSON.stringify({ error: 'internal' }));
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  for (const [k, v] of Object.entries(env)) {
    if (process.env[k] === undefined) process.env[k] = v;
  }
  return { plugins: [react(), devApi()] };
});
