// Loads the prompts in ai/prompts/*.md. Edit the .md files to change what the AI
// is told; restart the server to pick up a change. Server only (reads files).
//
// {{name}} in a prompt is filled in at run time (see fill()).
import { readFileSync } from 'node:fs';

const read = (name) =>
  readFileSync(new URL(`./prompts/${name}.md`, import.meta.url), 'utf8')
    .replace(/\r\n/g, '\n') // a file saved on Windows reads the same
    .replace(/\n$/, '');

/** Put values into a prompt's {{placeholders}}. An unknown placeholder is left as it is. */
export const fill = (text, values) => text.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in values ? String(values[k]) : m));

export const PROMPTS = {
  /** The scam check: judges what the elder described. */
  scamCheck: read('scam-check'),
  /** Added to scamCheck when the AI hears the recording itself instead of a transcript. */
  scamCheckAudio: read('scam-check-audio'),
  /** Call Guard: listens to a live speakerphone call. */
  callGuard: read('call-guard'),
  /** The daily "How are you feeling today?" check-in. */
  checkIn: read('check-in'),
  /** One spoken yes / no answer. */
  yesNo: read('yes-no'),
  /** Speech to text. {{languages}} */
  transcribe: read('transcribe'),
  /** Family app sign-up by voice: places spoken details into the form's fields. */
  familySetup: read('family-setup'),
  /** Story time: who the storyteller is. */
  storyWriter: read('story-writer'),
  /** Story time: one story. {{scam}} {{language}} {{avoid}} */
  story: read('story'),
};
