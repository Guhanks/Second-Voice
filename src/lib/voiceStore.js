// Trusted Voice: the only audio Second Voice stores. Kept in IndexedDB on this
// device, never uploaded.

const DB = 'second-voice';
const STORE = 'kv';
const KEY = 'trusted-voice';

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run(mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
  });
}

export const saveVoice = (blob) => run('readwrite', (s) => s.put(blob, KEY));
export const deleteVoice = () => run('readwrite', (s) => s.delete(KEY));
export const loadVoice = () => run('readonly', (s) => s.get(KEY)).catch(() => null);

export async function playVoice(signal) {
  const blob = await loadVoice();
  if (!blob) return false;
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  try {
    await audio.play();
    await new Promise((resolve) => {
      audio.onended = resolve;
      audio.onerror = resolve;
      signal?.addEventListener('abort', () => {
        audio.pause();
        resolve();
      });
      setTimeout(resolve, 35000);
    });
  } catch {
    return false;
  } finally {
    URL.revokeObjectURL(url);
  }
  return true;
}
