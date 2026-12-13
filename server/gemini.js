// Shared Gemini caller: one structured-JSON request with a model fallback chain.
// Used by /api/analyze (text transcript) and /api/listen (recorded audio).
// Free-tier models are sometimes overloaded ("503 high demand"), so it tries them
// in order until one answers. 3.6 Flash first: in testing on 30 Nov 2026 it
// passed the eval, usually in about 2 s, while 3.8 Flash was overloaded on every
// request. GEMINI_MODEL (if set) goes first.

import { GENERATION, TEXT_MODELS as FALLBACK_MODELS } from '../ai/models.js';
import { SAFETY } from '../ai/guardrails.js';
import { geminiKeys, isResting, keyLabel, keyModelPairs, rejectKey, resetKeys, restKey } from './keys.js';
import { groqJson, groqTranscribe, hasGroq, WHISPER_MODEL } from './groq.js';

export { SAFETY };
export const models = () => [...new Set([process.env.GEMINI_MODEL, ...FALLBACK_MODELS].filter(Boolean))];

export const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';

const RETRYABLE = new Set([
  'upstream_unreachable',
  'rate_limited',
  'overloaded',
  'upstream_error',
  'not_found',
  'bad_output',
  'truncated',
]);

// Gemini's content filters: SAFETY, in ai/guardrails.js.

export const fail = (status, error) => ({ status, body: { error } });

/**
 * Ask Gemini for one JSON object matching `schema`, trying each model in turn.
 * @param {object} o
 * @param {string} o.system         system instruction
 * @param {object[]} o.parts        user content parts (text and/or inlineData)
 * @param {object} o.schema         Gemini responseSchema
 * @param {(v:object)=>boolean} o.validate  extra check on the parsed object
 * @param {number} o.firstTimeoutMs time for the first model
 * @param {number} o.laterTimeoutMs time for each fallback model (the whole call ends after first + later)
 * @param {number} [o.hedgeMs]      ask the next model too if no answer by then (0 = never)
 * @param {string} o.tag            label for logs
 * @returns {Promise<{status:number, body:object}>} body includes `model` on success, and `race` always
 */
// Token counts of recent calls (in-memory, last 200), for the cost-per-check
// numbers in `npm run eval`. Never sent to clients.
const usageLog = [];
export const recentUsage = () => usageLog.slice();
function logUsage(model, meta) {
  if (!meta) return;
  usageLog.push({
    model,
    input: meta.promptTokenCount || 0,
    audioInput: (meta.promptTokensDetails || []).find((d) => d.modality === 'AUDIO')?.tokenCount || 0,
    output: (meta.candidatesTokenCount || 0) + (meta.thoughtsTokenCount || 0), // thinking is billed as output
  });
  if (usageLog.length > 200) usageLog.shift();
}

/**
 * Gemini first (every key, every model), then Groq if all of them failed or are
 * resting. Same arguments and answer as before; see geminiRace().
 */
export async function generateJson(o) {
  const t0 = Date.now();
  const out = geminiKeys().length ? await geminiRace(o) : fail(503, 'not_configured');
  if (out.status === 200 || !hasGroq() || !FALL_BACK_ON.has(out.body.error)) return out;
  console.warn(`${o.tag || 'gemini'}: Gemini ${out.body.error}, asking Groq`);
  const race = out.body.race || { ms: 0, hedgeMs: 0, attempts: [], skipped: [] };
  const g = await groqFallback(o, race, t0);
  return g.status === 200 ? g : { ...out, body: { ...out.body, race: { ...race, ms: Date.now() - t0 } } };
}

// Gemini failures that Groq can stand in for (not a blocked or invalid request).
const FALL_BACK_ON = new Set(['not_configured', 'rate_limited', 'overloaded', 'upstream_unreachable', 'upstream_error', 'not_found', 'bad_output', 'truncated']);

/** Groq: Whisper for any recording in the request, then gpt-oss for the JSON answer. */
async function groqFallback({ system, parts, schema, validate }, race, t0) {
  const attempts = race.attempts.slice();
  const step = (model, why, startMs, out) =>
    attempts.push({ model: `groq/${model}`, why, startMs: startMs - t0, ms: Date.now() - startMs, outcome: out.status === 200 ? 'won' : out.body.error });
  const texts = [];
  let heard = false;
  for (const p of parts) {
    if (p.inlineData) {
      const s = Date.now();
      const w = await groqTranscribe(Buffer.from(p.inlineData.data, 'base64'), p.inlineData.mimeType);
      step(WHISPER_MODEL, 'fallback', s, w);
      if (w.status !== 200) return { ...w, body: { ...w.body, race: { ...race, attempts, ms: Date.now() - t0 } } };
      heard = true;
      texts.push(`Speech-to-text of the recording (Whisper; it may contain mistakes; language heard: ${w.body.language}):\n"${w.body.transcript}"`);
    } else if (typeof p.text === 'string') texts.push(p.text);
  }
  const s = Date.now();
  const out = await groqJson({
    system: heard
      ? `${system}\n\nThis time you receive a speech-to-text transcript of the recording instead of the audio. Use it as the transcript, as given; judge clarity from it (empty or garbled means "unclear").`
      : system,
    text: texts.join('\n\n'),
    schema,
    validate,
  });
  step(out.model || 'chat', 'fallback', s, out);
  const body = { ...out.body, race: { ...race, attempts, ms: Date.now() - t0 } };
  if (out.status !== 200) return { ...out, body };
  return { status: 200, body: { ...body, model: `groq/${out.model}`, tokens: out.usage, asked: attempts.length } };
}

async function geminiRace({
  system,
  parts,
  schema,
  validate,
  firstTimeoutMs,
  laterTimeoutMs,
  hedgeMs = 5000,
  tag = 'gemini',
}) {
  // Every key x model pair. One whose quota is used up is skipped for a while, so a
  // live call isn't spent waiting on it; if every pair is resting, Groq answers
  // (or, without Groq, they are all tried anyway).
  const all = keyModelPairs(models());
  const ready = all.filter((p) => !isResting(p.key, p.model));
  if (!ready.length && hasGroq())
    return { ...fail(429, 'rate_limited'), body: { error: 'rate_limited', race: { ms: 0, hedgeMs, attempts: [], skipped: all.map((p) => ({ model: p.model, key: keyLabel(p.key), outcome: 'resting' })) } } };
  // A model that was just overloaded or too slow goes to the back of the line for a
  // while: the next request goes straight to the model that is answering today.
  const benched = (p) => benchUntil.get(p.model) > Date.now();
  const pool = ready.length ? ready : all;
  const queue = [...pool.filter((p) => !benched(p)), ...pool.filter(benched)];
  const several = geminiKeys().length > 1;
  const t0 = Date.now();
  const deadline = t0 + firstTimeoutMs + laterTimeoutMs;

  // The race, for the tech trace (/app?debug=1): every model asked, why (first, hedge,
  // or fallback after a failure), when, for how long, and how it ended. Returned with
  // failures too, so the phone can show why it fell back to its own questions.
  const attempts = [];
  const skipped = all.filter((p) => !pool.includes(p)).map((p) => ({ model: p.model, ...(several && { key: keyLabel(p.key) }), outcome: 'resting' }));
  const raceOf = () => ({ ms: Date.now() - t0, hedgeMs, attempts: attempts.map((a) => ({ ...a })), skipped });

  // Hedged requests: if a model hasn't answered after `hedgeMs` (a slow or
  // overloaded free-tier model), the next model is asked in parallel and the first
  // good answer wins. A model that fails starts the next one at once. So the slow
  // tail is ~hedgeMs + one answer, not one full timeout after another.
  // At most two requests are in flight; hedgeMs = 0 turns hedging off.
  return new Promise((resolve) => {
    let last = fail(502, 'upstream_error');
    let inflight = 0;
    let started = 0;
    let done = false;
    let noMore = false; // a "won't help to try another model" error came back: start nothing new
    let hedge = null;
    const running = new Map(); // AbortController -> its attempt
    const finish = (out) => {
      if (done) return;
      done = true;
      clearTimeout(hedge);
      for (const [ctl, a] of running) {
        if (out.status === 200 && a.model !== out.body.model) bench(a.model); // overtaken: too slow right now
        a.ms = Date.now() - t0 - a.startMs;
        a.outcome = 'cancelled';
        ctl.abort(); // the slower request is no longer needed
      }
      resolve({ ...out, body: { ...out.body, race: raceOf() } });
    };
    const launch = (why) => {
      if (done) return;
      const left = deadline - Date.now();
      if (noMore || !queue.length || left < 1000) {
        if (!inflight) finish(last);
        return;
      }
      const { key, model } = queue.shift();
      const ctl = new AbortController();
      const timeoutMs = Math.min(started++ ? laterTimeoutMs : firstTimeoutMs, left);
      const a = { model, ...(several && { key: keyLabel(key) }), why, startMs: Date.now() - t0, timeoutMs };
      attempts.push(a);
      running.set(ctl, a);
      inflight += 1;
      callModel({ model, key, system, parts, schema, validate, timeoutMs, signal: ctl.signal }).then((out) => {
        inflight -= 1;
        running.delete(ctl);
        if (done) return;
        a.ms = Date.now() - t0 - a.startMs;
        // A timeout and a network failure look the same to fetch; the clock tells them apart.
        a.outcome =
          out.status === 200 ? 'won' : out.body.error === 'upstream_unreachable' && a.ms >= timeoutMs - 250 ? 'timeout' : out.body.error;
        // model, tokens and how many models were asked: shown under "How Second Voice decided".
        if (out.status === 200) return finish({ status: 200, body: { ...out.body, model, tokens: out.usage, asked: started } });
        last = out;
        if (out.body.error === 'rate_limited') restKey(key, model, out.retryMs || 60000);
        if (out.body.error === 'overloaded' || out.body.error === 'upstream_unreachable') bench(model);
        if (out.body.error === 'not_configured' && queue.some((p) => p.key !== key)) {
          // This key was refused, but there are others: set it aside and carry on.
          rejectKey(key);
          for (let i = queue.length - 1; i >= 0; i--) if (queue[i].key === key) queue.splice(i, 1);
          console.warn(`${tag}: ${keyLabel(key)} refused, trying the next key`);
          return launch('fallback');
        }
        if (!RETRYABLE.has(out.body.error)) {
          // Bad key, blocked content: another model won't help. But a request already
          // running (a hedge) may still answer, so let it finish first.
          noMore = true;
          clearTimeout(hedge);
          if (!inflight) finish(out);
          return;
        }
        console.warn(`${tag}: ${model}${several ? ` (${keyLabel(key)})` : ''} -> ${out.body.error}, trying next`);
        launch('fallback');
      });
      clearTimeout(hedge);
      if (hedgeMs > 0 && queue.length)
        hedge = setTimeout(() => {
          if (!done && inflight < 2) {
            console.warn(`${tag}: ${model} slow after ${hedgeMs} ms, asking ${queue[0].model} too`);
            launch('hedge');
          }
        }, hedgeMs);
    };
    launch('first');
  });
}

// (key, model) -> resting after a 429: see keys.js
// model -> time until which it is tried last (overloaded, timed out or overtaken)
const benchUntil = new Map();
const BENCH_MS = 90000;
const bench = (model) => benchUntil.set(model, Date.now() + BENCH_MS);
/** Tests only. */
export const resetModelHealth = () => {
  resetKeys();
  benchUntil.clear();
};
/** How long Google asks us to wait: its RetryInfo, or longer for a daily quota. */
export function retryDelayMs(detail) {
  if (/PerDay/i.test(detail)) return 30 * 60000;
  const m = String(detail).match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/);
  return m ? Math.min(10 * 60000, Math.max(5000, Number(m[1]) * 1000)) : 60000;
}

async function callModel({ model, key, system, parts, schema, validate, timeoutMs, signal }) {
  // Gemini 3 models take a thinking level; "low" keeps the spoken answer quick.
  // ("minimal" is rejected by 3.8 Flash.) Older models don't get this field.
  const thinking = /^gemini-3/.test(model) ? { thinkingConfig: { thinkingLevel: GENERATION.thinkingLevel } } : {};

  let res;
  try {
    res = await fetch(`${ENDPOINT}/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts }],
        safetySettings: SAFETY,
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: schema,
          temperature: GENERATION.temperature,
          maxOutputTokens: GENERATION.maxOutputTokens,
          ...thinking,
        },
      }),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
    });
  } catch {
    return fail(504, 'upstream_unreachable'); // network error, timeout, or no longer needed
  }

  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    if (res.status === 429) return { ...fail(429, 'rate_limited'), retryMs: retryDelayMs(detail) }; // free-tier quota used up
    if (res.status === 503) return fail(503, 'overloaded'); // "high demand", usually temporary
    if (res.status === 404) return fail(502, 'not_found'); // model not available to this key
    if (res.status === 400 && /API_KEY_INVALID|API key not valid/i.test(detail)) return fail(503, 'not_configured');
    if (res.status === 401 || res.status === 403) return fail(503, 'not_configured');
    console.error('gemini error', res.status, detail.slice(0, 500));
    return fail(502, 'upstream_error');
  }

  const data = await res.json().catch(() => null);
  logUsage(model, data?.usageMetadata);
  if (data?.promptFeedback?.blockReason) return fail(502, 'blocked');
  const cand = data?.candidates?.[0];
  if (!cand) return fail(502, 'bad_output');
  if (cand.finishReason === 'MAX_TOKENS') return fail(502, 'truncated');
  if (cand.finishReason && cand.finishReason !== 'STOP') return fail(502, 'blocked');

  // Thinking models may return thought parts; the answer is the non-thought text.
  const text = (cand.content?.parts || [])
    .filter((p) => typeof p.text === 'string' && !p.thought)
    .map((p) => p.text)
    .join('');
  let v;
  try {
    v = JSON.parse(text);
  } catch {
    return fail(502, 'bad_output');
  }
  if (!v || typeof v !== 'object' || (validate && !validate(v))) return fail(502, 'bad_output');
  const meta = data?.usageMetadata;
  const usage = meta ? { in: meta.promptTokenCount || 0, out: (meta.candidatesTokenCount || 0) + (meta.thoughtsTokenCount || 0) } : null;
  return { status: 200, body: v, usage };
}
