// Offline safety net: a local keyword check used when the network or the
// LLM is unavailable, and as a floor under the LLM's verdict.
// The word lists and the scoring live in ai/guardrails.js.
export { keywordCheck, KEYWORD_FLOOR_SCORE } from '../../ai/guardrails.js';
