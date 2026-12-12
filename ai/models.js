// Which Gemini models do the thinking, and how.
// GEMINI_MODEL (environment variable), if set, is tried first.

/**
 * Tried in this order until one answers (free-tier models are sometimes overloaded).
 * 3.6 Flash first: in testing on 30 Nov 2026 it passed the eval, usually in about 2 s,
 * while 3.8 Flash was overloaded on every request.
 */
export const TEXT_MODELS = ['gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'];

/** For every structured answer (scam check, Call Guard, check-in, stories). */
export const GENERATION = {
  temperature: 0.2, // steady, repeatable verdicts
  maxOutputTokens: 4096,
  // Gemini 3 models think before answering; "low" keeps the spoken answer quick.
  // ("minimal" is rejected by 3.8 Flash.) Older models don't get this setting.
  thinkingLevel: 'low',
};
