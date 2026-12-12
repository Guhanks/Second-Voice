// How Second Voice sounds. Environment variables (in brackets) override the defaults.
// Gemini's voices: Sulafat "Warm", Vindemiatrix "Gentle", Gacrux "Mature",
// Achird "Friendly", Orus "Firm", Algenib "Gravelly" … (30 in all).

/** Warnings, questions and short replies: the fast voice model. */
export const SPEECH = {
  model: () => process.env.GEMINI_TTS_MODEL || 'gemini-3.8-flash-lite-tts', // (GEMINI_TTS_MODEL)
  voice: () => process.env.GEMINI_TTS_VOICE || 'Sulafat', // (GEMINI_TTS_VOICE)
};

/**
 * Speaking styles the app may ask for by name ('calm' or 'story'). A fixed list, never
 * free text from a request, so nobody can steer the voice model. Keep them short:
 * long style text makes Gemini's voice drift.
 */
export const STYLES = {
  calm: 'calm, warm and reassuring, speaking slowly and clearly', // verdicts, warnings
  story: 'warm, unhurried storytelling', // Story time, a paragraph at a time (the backup)
};

/** Story time: each story voiced once, as a radio play with two voices. */
export const STORY = {
  model: () => process.env.GEMINI_STORY_TTS_MODEL || 'gemini-3.8-flash-tts', // Google's expressive model (GEMINI_STORY_TTS_MODEL)
  narrator: () => process.env.GEMINI_STORY_VOICE || 'Sulafat', // the storyteller (GEMINI_STORY_VOICE)
  caller: () => process.env.GEMINI_CALLER_VOICE || 'Orus', // the scam caller (GEMINI_CALLER_VOICE)
  styles: { narrator: 'warm, unhurried storytelling', caller: 'firm, official, pushy' },
};

/** Optional: Sarvam Bulbul, voices made for Indian languages (SARVAM_API_KEY). */
export const SARVAM = {
  model: () => process.env.SARVAM_MODEL || 'bulbul:v3', // (SARVAM_MODEL)
  speaker: () => process.env.SARVAM_SPEAKER || undefined, // unset: Sarvam's default (SARVAM_SPEAKER)
  // App language -> Sarvam's code. Sarvam writes Odia as od-IN, and has no Assamese or Urdu.
  langs: { en: 'en-IN', hi: 'hi-IN', ta: 'ta-IN', te: 'te-IN', kn: 'kn-IN', ml: 'ml-IN', bn: 'bn-IN', mr: 'mr-IN', gu: 'gu-IN', pa: 'pa-IN', or: 'od-IN' },
  // Sarvam has no style text: the same feeling comes from pace and temperature.
  delivery: {
    calm: { pace: 0.85, temperature: 0.4 }, // slow and steady for warnings
    story: { pace: 0.95, temperature: 0.7 }, // a little livelier, like someone telling it
  },
};
