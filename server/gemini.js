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
 * @param {number} o.laterTimeoutMs time for each fallback model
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

export async function generateJson({ system, parts, schema, validate, firstTimeoutMs, laterTimeoutMs, tag = 'gemini' }) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return fail(503, 'not_configured');

  let last = fail(502, 'upstream_error');
  // Models that just said "quota used up" are skipped for a while, so a live call
  // isn't spent waiting on them; if every model is resting, try them all anyway.
  const all = models();
  const ready = all.filter((m) => !(coolUntil.get(m) > Date.now()));
  for (const [i, model] of (ready.length ? ready : all).entries()) {
    const out = await callModel({ model, key, system, parts, schema, validate, timeoutMs: i ? laterTimeoutMs : firstTimeoutMs });
    if (out.status === 200) return { status: 200, body: { ...out.body, model } };
    last = out;
    if (out.body.error === 'rate_limited') coolUntil.set(model, Date.now() + (out.retryMs || 60000));
    if (!RETRYABLE.has(out.body.error)) break; // bad key, blocked content: another model won't help
    console.warn(`${tag}: ${model} -> ${out.body.error}, trying next model`);
  }
  return last;
}

// model -> time until which it is skipped after a 429 (in memory only)
const coolUntil = new Map();
/** How long Google asks us to wait: its RetryInfo, or longer for a daily quota. */
export function retryDelayMs(detail) {
  if (/PerDay/i.test(detail)) return 30 * 60000;
  const m = String(detail).match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/);
  return m ? Math.min(10 * 60000, Math.max(5000, Number(m[1]) * 1000)) : 60000;
}

async function callModel({ model, key, system, parts, schema, validate, timeoutMs }) {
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
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    return fail(504, 'upstream_unreachable'); // network error or timeout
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
