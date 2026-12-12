// "How Second Voice decided": the logic behind one verdict, in plain words, under the
// result. For curious families and evaluators; collapsed by default so an elder only
// sees the answer. Built from what the server and the phone already know: no extra calls.

import { costInr } from './cost.js';

/** @returns {string[]} one line per fact, English */
export function traceLines(v) {
  if (!v) return [];
  const source = String(v.source || '');
  const base = source.replace(/\+floor$/, '');
  const ai = v.model ? `Gemini AI (${v.model})` : 'Gemini AI';
  const lines = [];
  const engine = {
    voice: `Heard by ${ai} straight from the voice: speech and judgement in one step.`,
    llm: `The phone's own speech recognition wrote down the words; ${ai} judged them.`,
    offline: 'Offline keyword check on the phone: the AI could not be reached, so the answer is a cautious one.',
    demo: 'A ready-made demo call: no AI was used.',
    fallback: 'No speech could be understood, so three yes/no questions decided it.',
    guard: `Call Guard: ${ai} judged the call live, from the speaker, a few seconds at a time.`,
  }[base];
  if (engine) lines.push(engine);
  // Time only means something when the AI or the offline check answered (not after questions or a demo).
  if (Number.isFinite(v.latencyMs) && !['fallback', 'demo'].includes(base))
    lines.push(`Answered ${(v.latencyMs / 1000).toFixed(1)} s ${base === 'guard' ? 'after that part of the call' : 'after you finished speaking'}.`);
  if (v.asked > 1)
    lines.push(`${v.asked} AI models were asked (the first was slow or busy); the first good answer was used.`);
  const rules = Array.isArray(v.rules) ? v.rules : [];
  if (rules.includes('authority'))
    lines.push('Safety rule in our code: a caller claiming to be a bank, police or government is never rated "safe", so this was raised to "be careful".');
  const number = v.trace?.rules?.find((r) => r.id === 'number_network')?.number;
  if (rules.includes('number'))
    lines.push(
      `Safety rule in our code: the number you mentioned (${number?.masked || 'the caller'}) was reported for scams by ${number?.families ?? 'several'} families, so this was raised to "be careful".`,
    );
  else if (number?.reported)
    lines.push(`Scam Number Network: the number you mentioned (${number.masked}) was reported for scams by ${number.families} ${number.families === 1 ? 'family' : 'families'}.`);
  if (source.endsWith('+floor'))
    lines.push('Safety rule in our code: scam words were heard (such as OTP or arrest), so a "safe" answer was raised to "be careful".');
  if (!rules.length && !source.endsWith('+floor') && ['voice', 'llm', 'guard'].includes(base))
    lines.push('Safety rules checked (official callers, scam words): none needed to change the answer.');
  if (v.atRisk)
    lines.push('Golden hour: you said a code, PIN or app had already gone to the caller, so the family alert was marked urgent and four steps to stop the money were spoken, with "switch off the internet" last.');
  const rupees = costInr(v.model, v.tokens);
  if (rupees !== null) {
    lines.push(`Cost of this check at Google's paid price: about ₹${rupees.toFixed(2)} (${v.tokens.in} + ${v.tokens.out} tokens). Free on today's free tier.`);
  }
  lines.push('Kept on our server: only the verdict, scam type and timing, never the words, unless you choose to tell your family.');
  return lines;
}
