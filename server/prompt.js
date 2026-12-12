// The prompts live in ai/prompts/*.md and the scam types in ai/scams.js (see ai/README.md).
// This file keeps the names the server already imports.
import { PROMPTS } from '../ai/prompts.js';

export { SCAM_TYPES } from '../ai/scams.js';
export const SYSTEM_PROMPT = PROMPTS.scamCheck;
export const AUDIO_ADDENDUM = `\n\n${PROMPTS.scamCheckAudio}`;
export const CHECKIN_PROMPT = PROMPTS.checkIn;
export const YESNO_PROMPT = PROMPTS.yesNo;
export const CALLGUARD_PROMPT = PROMPTS.callGuard;
