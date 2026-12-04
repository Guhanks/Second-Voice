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
 * Live server events with automatic reconnect. Returns a stop function.
 * handlers: { [eventName]: (data) => void }
 */
export function liveEvents(url, handlers) {
  let es = null;
  let stopped = false;
  let retry = 1000;
  const open = () => {
    if (stopped || typeof EventSource === 'undefined') return;
    es = new EventSource(url);
    es.addEventListener('hello', () => (retry = 1000));
    for (const [name, fn] of Object.entries(handlers)) {
      es.addEventListener(name, (e) => {
        try {
          fn(JSON.parse(e.data));
        } catch {
          /* ignore a malformed event */
        }
      });
    }
    es.onerror = () => {
      es.close();
      if (!stopped) setTimeout(open, (retry = Math.min(retry * 2, 30000)));
    };
  };
  open();
  return () => {
    stopped = true;
    es?.close();
  };
}

/** Tel: link from any typed Indian number ("98765 43210", "+91-98765-43210"). */
export function telHref(phone) {
  const digits = String(phone || '').replace(/[^\d+]/g, '');
  if (!digits) return null;
  return `tel:${digits.startsWith('+') ? digits : digits.length === 10 ? `+91${digits}` : `+${digits}`}`;
}
