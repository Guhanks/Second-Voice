// Small fetch helper and safe localStorage access, shared by both apps.

export class ApiError extends Error {
  constructor(status, code) {
    super(code || `http_${status}`);
    this.status = status;
    this.code = code;
  }
}

/** JSON API call. Throws ApiError on a non-2xx answer. */
export async function api(path, { method = 'GET', body, token, raw, type, signal, timeoutMs = 15000 } = {}) {
  if (signal?.aborted) throw new ApiError(0, 'aborted');
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  let payload;
  if (raw) {
    payload = raw;
    headers['content-type'] = type || 'application/octet-stream';
  } else if (body !== undefined) {
    payload = JSON.stringify(body);
    headers['content-type'] = 'application/json';
  }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  const onAbort = () => ctl.abort();
  signal?.addEventListener('abort', onAbort);
  try {
    const res = await fetch(path, { method, headers, body: payload, signal: ctl.signal });
    const data = (res.headers.get('content-type') || '').includes('json') ? await res.json().catch(() => ({})) : null;
    if (!res.ok) throw new ApiError(res.status, data?.error);
    return data ?? {};
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(0, signal?.aborted ? 'aborted' : 'network');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

export const store = {
  get(k) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      if (v == null) localStorage.removeItem(k);
      else localStorage.setItem(k, v);
    } catch {
      /* private mode: the app still works for this visit */
    }
  },
  getJson(k) {
    try {
      return JSON.parse(this.get(k) || 'null');
    } catch {
      return null;
    }
  },
  setJson(k, v) {
    this.set(k, v == null ? null : JSON.stringify(v));
  },
};

/**
 * Live server events (Server-Sent Events) with automatic reconnect. Returns a
 * stop function. Read with fetch rather than EventSource so the sign-in token
 * travels in the Authorization header, never in the URL.
 * handlers: { [eventName]: (data) => void }; token: () => string | null
 */
export function liveEvents(url, handlers, token) {
  let stopped = false;
  let hidden = false;
  let retry = 1000;
  let ctl = null;
  let timer = null;
  const dispatch = (block) => {
    let event = 'message';
    const data = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
    }
    if (!data.length) return; // a keep-alive comment
    if (event === 'hello') retry = 1000;
    const fn = handlers[event];
    if (!fn) return;
    try {
      fn(JSON.parse(data.join('\n')));
    } catch {
      /* ignore a malformed event */
    }
  };
  const open = async () => {
    if (stopped || hidden || typeof fetch === 'undefined') return;
    ctl = new AbortController();
    try {
      const t = token?.();
      const res = await fetch(url, {
        headers: { accept: 'text/event-stream', ...(t ? { authorization: `Bearer ${t}` } : {}) },
        cache: 'no-store',
        signal: ctl.signal,
      });
      if (res.status === 401) handlers.unauthorized?.(); // signed out or removed: let the app check
      if (!res.ok || !res.body) throw new Error(`http_${res.status}`);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        // CRLF may be split across chunks: normalise only up to a trailing "\r".
        const cut = buf.endsWith('\r') ? buf.length - 1 : buf.length;
        buf = buf.slice(0, cut).replace(/\r\n?/g, '\n') + buf.slice(cut);
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          dispatch(buf.slice(0, i));
          buf = buf.slice(i + 2);
        }
      }
    } catch {
      /* dropped, refused or stopped: retry below unless stopped */
    }
    if (!stopped && !hidden) timer = setTimeout(open, (retry = Math.min(retry * 2, 30000)));
  };
  // A page left by a full navigation can sit in the browser's back/forward cache with
  // this stream still open, holding one of the ~6 connections a browser allows per
  // site over HTTP/1.1 (localhost, a laptop demo) until the next ping. Enough of those
  // and the next page's requests stall. So: close it when the page is hidden, and open
  // a fresh one if the page comes back from that cache.
  const onHide = () => {
    hidden = true;
    clearTimeout(timer);
    ctl?.abort();
  };
  const onShow = (e) => {
    if (!e.persisted || stopped) return;
    hidden = false;
    retry = 1000;
    open();
  };
  globalThis.addEventListener?.('pagehide', onHide);
  globalThis.addEventListener?.('pageshow', onShow);
  open();
  return () => {
    stopped = true;
    clearTimeout(timer);
    ctl?.abort();
    globalThis.removeEventListener?.('pagehide', onHide);
    globalThis.removeEventListener?.('pageshow', onShow);
  };
}

/** Fetch audio with the sign-in header; returns an object URL (revoke it when done) or null. */
export async function audioUrl(path, token, { signal } = {}) {
  try {
    const res = await fetch(path, { headers: token ? { authorization: `Bearer ${token}` } : {}, cache: 'no-store', signal });
    if (!res.ok) return null;
    return URL.createObjectURL(await res.blob());
  } catch {
    return null;
  }
}

/** Tel: link from any typed Indian number ("98765 43210", "+91-98765-43210"). */
export function telHref(phone) {
  const digits = String(phone || '').replace(/[^\d+]/g, '');
  if (!digits) return null;
  if (digits.startsWith('+')) return `tel:${digits}`;
  const n = digits.length === 11 && digits.startsWith('0') ? digits.slice(1) : digits; // "098765 43210"
  return `tel:${n.length === 10 ? `+91${n}` : `+${n}`}`;
}
