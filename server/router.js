// One API router shared by the production server (server/index.js, used by
// Docker) and the Vite dev server, so both behave identically.
import { analyze } from './analyze.js';
import { alert } from './alert.js';
import { tts } from './tts.js';
import { transcribe } from './transcribe.js';
import { replies, replyAudio } from './replies.js';

const POST_ROUTES = { '/api/analyze': analyze, '/api/alert': alert, '/api/tts': tts, '/api/transcribe': transcribe };
const GET_ROUTES = { '/api/replies': replies, '/api/reply-audio': replyAudio };

/** Which optional keys are configured. Never returns the values. */
export function health() {
  return {
    status: 200,
    body: {
      ok: true,
      gemini: Boolean(process.env.GEMINI_API_KEY),
      telegram: Boolean(process.env.TELEGRAM_BOT_TOKEN),
    },
  };
}

/**
 * @param {URLSearchParams} [query]
 * @returns {Promise<{status:number, body?:object, audio?:Buffer, type?:string} | null>} null = not an API route
 */
export async function routeApi(method, pathname, body, query = new URLSearchParams()) {
  if (pathname === '/api/health')
    return method === 'GET' || method === 'HEAD' ? health() : { status: 405, body: { error: 'method_not_allowed' } };
  if (GET_ROUTES[pathname])
    return method === 'GET' ? GET_ROUTES[pathname](query) : { status: 405, body: { error: 'method_not_allowed' } };
  const handler = POST_ROUTES[pathname];
  if (!handler) return pathname.startsWith('/api/') ? { status: 404, body: { error: 'not_found' } } : null;
  if (method !== 'POST') return { status: 405, body: { error: 'method_not_allowed' } };
  return handler(body);
}
