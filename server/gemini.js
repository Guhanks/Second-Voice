// Shared Gemini caller: one structured-JSON request with a model fallback chain.
// Used by /api/analyze (text transcript) and /api/listen (recorded audio).
// Free-tier models are sometimes overloaded ("503 high demand"), so it tries them
// in order until one answers. 3.6 Flash first: in testing on 30 Nov 2026 it
// passed the eval, usually in about 2 s, while 3.8 Flash was overloaded on every
// request. GEMINI_MODEL (if set) goes first.

const FALLBACK_MODELS = ['gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'];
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

// Victims describe threats, drugs and arrests; don't let default filters block
// the very descriptions we need to judge. Only clearly high-harm output is blocked.
export const SAFETY = [
  'HARM_CATEGORY_HARASSMENT',
  'HARM_CATEGORY_HATE_SPEECH',
  'HARM_CATEGORY_SEXUALLY_EXPLICIT',
  'HARM_CATEGORY_DANGEROUS_CONTENT',
].map((category) => ({ category, threshold: 'BLOCK_ONLY_HIGH' }));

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
 * @returns {Promise<{status:number, body:object}>} body includes `model` on success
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

export async function generateJson({
  system,
  parts,
  schema,
  validate,
  firstTimeoutMs,
  laterTimeoutMs,
  hedgeMs = 5000,
  tag = 'gemini',
}) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return fail(503, 'not_configured');

  // Models that just said "quota used up" are skipped for a while, so a live call
  // isn't spent waiting on them; if every model is resting, try them all anyway.
  const all = models();
  const ready = all.filter((m) => !(coolUntil.get(m) > Date.now()));
  // A model that was just overloaded or too slow goes to the back of the line for a
  // while: the next request goes straight to the model that is answering today.
  const benched = (m) => benchUntil.get(m) > Date.now();
  const pool = ready.length ? ready : all;
  const queue = [...pool.filter((m) => !benched(m)), ...pool.filter(benched)];
  const deadline = Date.now() + firstTimeoutMs + laterTimeoutMs;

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
    const running = new Map(); // AbortController -> model
    const finish = (out) => {
      if (done) return;
      done = true;
      clearTimeout(hedge);
      for (const [ctl, m] of running) {
        if (out.status === 200 && m !== out.body.model) bench(m); // overtaken: too slow right now
        ctl.abort(); // the slower request is no longer needed
      }
      resolve(out);
    };
    const launch = () => {
      if (done) return;
      const left = deadline - Date.now();
      if (noMore || !queue.length || left < 1000) {
        if (!inflight) finish(last);
        return;
      }
      const model = queue.shift();
      const ctl = new AbortController();
      running.set(ctl, model);
      inflight += 1;
      const timeoutMs = Math.min(started++ ? laterTimeoutMs : firstTimeoutMs, left);
      callModel({ model, key, system, parts, schema, validate, timeoutMs, signal: ctl.signal }).then((out) => {
        inflight -= 1;
        running.delete(ctl);
        if (done) return;
        if (out.status === 200) return finish({ status: 200, body: { ...out.body, model } });
        last = out;
        if (out.body.error === 'rate_limited') coolUntil.set(model, Date.now() + (out.retryMs || 60000));
        if (out.body.error === 'overloaded' || out.body.error === 'upstream_unreachable') bench(model);
        if (!RETRYABLE.has(out.body.error)) {
          // Bad key, blocked content: another model won't help. But a request already
          // running (a hedge) may still answer, so let it finish first.
          noMore = true;
          clearTimeout(hedge);
          if (!inflight) finish(out);
          return;
        }
        console.warn(`${tag}: ${model} -> ${out.body.error}, trying next model`);
        launch();
      });
      clearTimeout(hedge);
      if (hedgeMs > 0 && queue.length)
        hedge = setTimeout(() => {
          if (!done && inflight < 2) {
            console.warn(`${tag}: ${model} slow after ${hedgeMs} ms, asking ${queue[0]} too`);
            launch();
          }
        }, hedgeMs);
    };
    launch();
  });
}

// model -> time until which it is skipped after a 429 (in memory only)
const coolUntil = new Map();
// model -> time until which it is tried last (overloaded, timed out or overtaken)
const benchUntil = new Map();
const BENCH_MS = 90000;
const bench = (model) => benchUntil.set(model, Date.now() + BENCH_MS);
/** Tests only. */
export const resetModelHealth = () => {
  coolUntil.clear();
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
  const thinking = /^gemini-3/.test(model) ? { thinkingConfig: { thinkingLevel: 'low' } } : {};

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
          temperature: 0.2,
          maxOutputTokens: 4096,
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
  return { status: 200, body: v };
}
