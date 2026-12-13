// Gemini API keys. Set one (GEMINI_API_KEY) or several (GEMINI_API_KEYS, comma-
// separated); both are used. Each request tries the first key's models first; a
// key that hits its limit on a model rests for as long as Google asks, and the
// next key takes over, so nobody waits on a used-up key. A rejected key (invalid,
// revoked) is set aside for 10 minutes. All in memory: a restart forgets it.

export function geminiKeys() {
  const list = [...String(process.env.GEMINI_API_KEYS || '').split(','), process.env.GEMINI_API_KEY];
  return [...new Set(list.map((k) => String(k || '').trim()).filter(Boolean))];
}
export const hasGemini = () => geminiKeys().length > 0;

const resting = new Map(); // "key|model" -> time until which it is skipped
const rejected = new Map(); // key -> time until which it is skipped

/** "key 2": how a key appears in logs and the tech trace (never the key itself). */
export const keyLabel = (key) => `key ${geminiKeys().indexOf(key) + 1}`;

/** This key's quota for this model is used up: skip it for `ms`. */
export const restKey = (key, model, ms) => resting.set(`${key}|${model}`, Date.now() + ms);
/** This key was refused (invalid or revoked): skip it for 10 minutes. */
export const rejectKey = (key) => rejected.set(key, Date.now() + 10 * 60000);
export const isResting = (key, model) => resting.get(`${key}|${model}`) > Date.now() || rejected.get(key) > Date.now();

/** Every key x model pair, in order: all of key 1's models, then key 2's… */
export const keyModelPairs = (models) => geminiKeys().flatMap((key) => models.map((model) => ({ key, model })));

/** Tests only. */
export function resetKeys() {
  resting.clear();
  rejected.clear();
}
