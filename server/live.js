// Live updates over Server-Sent Events (plain HTTP, no extra service).
// The elder's phone listens for family replies ("I'm calling you now"), and the
// Family app listens for new alerts while it is open. In-memory only: if the
// server restarts, clients reconnect and re-read state.

const channels = new Map(); // key -> Set<send>

const key = (kind, id) => `${kind}:${id}`;

/** Register a listener; returns an unsubscribe function. */
export function listenTo(kind, id, send) {
  const k = key(kind, id);
  if (!channels.has(k)) channels.set(k, new Set());
  channels.get(k).add(send);
  return () => {
    channels.get(k)?.delete(send);
    if (!channels.get(k)?.size) channels.delete(k);
  };
}

/** Send an event to every listener of (kind, id). Returns the listener count. */
export function publish(kind, id, event, data) {
  const set = channels.get(key(kind, id));
  if (!set) return 0;
  for (const send of set) {
    try {
      send(event, data);
    } catch {
      set.delete(send);
    }
  }
  return set.size;
}

export const listenerCount = (kind, id) => channels.get(key(kind, id))?.size || 0;
