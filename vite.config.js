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
        const url = new URL(req.url, 'http://localhost');
        if (!url.pathname.startsWith('/api/')) return next();
        try {
          const { serveApi } = await server.ssrLoadModule('/server/router.js');
          await serveApi(req, res, url);
        } catch (err) {
          if (err.status !== 413) console.error(err);
          res.statusCode = err.status === 413 ? 413 : 500;
          res.end(JSON.stringify({ error: err.status === 413 ? 'too_large' : 'internal' }));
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
