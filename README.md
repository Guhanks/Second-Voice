# Second Voice

**A second opinion for anyone being talked out of their money.**

Scam callers posing as police, CBI, customs or bank officials talk elderly Indians into transferring their savings. The whole crime happens inside a conversation, and its key instruction is always the same: *"Do not hang up. Do not tell your family."*

Second Voice is one big button. The elder presses it and describes what is happening, in their own language. Within seconds it answers **aloud, in that language**: is this a scam, one fact that proves it, and one thing to do. Then it asks *"Shall I tell Priya?"*. If they say yes, the daughter's phone gets a message telling her what happened and to call now. Last, it can play a 30-second message the daughter recorded earlier in her own voice.

> Built hands-free with Wispr Flow.

---

## Run it (no keys needed)

```bash
docker compose up --build
```

Open **http://localhost:3000** in **Chrome**. The app starts without a `.env` file. Features that need a key fall back safely, and `/#setup` shows "key not set" for each.

Without Docker, use `npm install && npm run dev`, then open http://localhost:5173.

On a phone, the microphone only works over HTTPS, so use the live link or a tunnel (`npx localtunnel --port 3000`). It also works on `localhost`.

Then:

- **`/?demo=1`**: tap the big button. A canned Tamil transcript plays through the full flow: verdict, spoken reply, consent question, and a simulated family alert. Each tap loads the next case (Tamil, Hindi, English, Telugu); `&case=2` picks one.
- **Long-press the big button (1.5 s)**: the same demo, hidden from the elder.
- **`/?demo=live`**: the demo transcripts sent to the real LLM (needs `GEMINI_API_KEY`).
- **`/#setup`**: the family setup screen (language, contact, Telegram, Trusted Voice recording).

With no keys at all, the real microphone flow still works end to end: the verdict comes from the offline keyword check instead of the LLM.

## Keys (all optional)

Copy `.env.example` to `.env`:

| Variable | Used for | Without it |
|---|---|---|
| `GEMINI_API_KEY` | The scam-detection call (server-side only). Free key from [Google AI Studio](https://aistudio.google.com/apikey), no billing | Offline keyword check gives a cautious warning |
| `GEMINI_MODEL` | Optional: a model to try first | Tries `gemini-3.6-flash` → `gemini-3.8-flash` → `gemini-3.5-flash-lite` |
| `PORT` | Optional: port for `npm start` only. `docker compose` always serves on 3000 | 3000 |
| `GEMINI_TTS_MODEL` / `GEMINI_TTS_VOICE` | Optional: the natural voice for phones without a voice in the language | `gemini-3.8-flash-lite-tts`, voice `Sulafat` (warm) |
| `TELEGRAM_BOT_TOKEN` | Sending the family alert | WhatsApp / SMS buttons with the message pre-filled |
| `TELEGRAM_CHAT_ID` | Default alert recipient | Set per device in `/#setup` |

The browser never sees a secret. Speech recognition and the phone's own voice are built into the browser and need no keys; the same `GEMINI_API_KEY` also powers the natural voice used when a phone has no voice for the language.

**Telegram in 5 minutes:** message @BotFather → `/newbot` → copy the token. The family member sends `/start` to the new bot, then gets their numeric chat ID from @userinfobot and enters it in `/#setup`. Press **Send test alert**.

## Deploy

```bash
npx vercel          # then add the env vars in the Vercel dashboard
```

`api/analyze.js` and `api/alert.js` become serverless functions; everything else is a static Vite build.

## Tests

```bash
npm test             # 74 checks, no keys or network needed (WAV encoding, speech detection, consent parsing…)
npm run eval         # live: 8 transcripts through Gemini, plus a Tamil voice sample
npm run make-audio   # voice the eval cases as worried, slow speakers (+ a noisy copy) into eval/audio/
npm run listen-check -- eval/audio/scam-ta-digital-arrest-noisy.wav   # what Gemini hears from a recording
```

`npm run eval` needs `GEMINI_API_KEY` in `.env`. It runs 8 hand-written transcripts (5 scams in Tamil, Hindi, English, Bengali and Marathi, plus 3 legitimate calls) through the real model. A legitimate call flagged as `scam` is a prompt bug: fix it in `server/prompt.js` first.

---

## How it works

```
1 Mic capture ─▶ 2 STT ─▶ 3 Detect + lock language ─▶ 4 LLM verdict (strict JSON)
                  │                                          │
                  │ 2 failed recognitions / no mic           ▼
                  └──▶ Fallback: 3 yes/no questions ──▶ 5 Spoken + large-text reply
                                                             │
                                          6 "Shall I tell Priya?" ─▶ 7 Family alert ─▶ Trusted Voice
```

| Stage | Implementation |
|---|---|
| Mic capture | The app records the voice itself (`src/lib/recorder.js`) with the browser's noise suppression, echo cancellation and gain control on, converts it to 16 kHz WAV, and detects speech from the audio level with an adaptive noise floor. The mic closes after **3 s of silence** (not 1 s), waits up to 20 s for speech, and stops at 60 s |
| Speech to text | **Gemini hears the recording** (`POST /api/listen`): it transcribes in the language's own script, detects the language **from the speech itself**, rates `clarity`, and judges the call, all in one call (about 3–4 s). If there's no key, no internet or no free quota, it falls back to the browser's `SpeechRecognition` and `/api/analyze` |
| Language | Detected from the voice by Gemini; nobody picks a language. The Setup language is only a hint, and the browser fallback detects it from the transcript's script |
| Verdict | One call to Google Gemini (free tier) with a JSON-schema output: `risk`, `scam_type`, `reason`, `summary`, `spoken_reply`, `reply_language`. Free models are sometimes overloaded, so it tries `gemini-3.6-flash` (11 s), then `gemini-3.8-flash` and `gemini-3.5-flash-lite` (6 s each). Measured on 30 Nov 2026: usually about 2 s, up to about 17 s when it had to fall back. Past 26 s the offline check answers. A caller claiming to be a bank, police or government can never be rated "safe"; this is enforced in code, not just in the prompt |
| Reply | The phone's own voice (`speechSynthesis` at **0.85×**) when installed. Otherwise natural speech from Gemini TTS (`/api/tts`, calm and slow, warm voice), with the next phrases prefetched while the verdict plays. Always shown in 36 px text too. Setup can force the natural voice |
| Consent | Spoken yes/no in any of the 13 languages, or two huge Yes/No buttons. **Nothing is sent without a yes.** |
| Alert | Telegram bot (server-side). Falls back to pre-filled WhatsApp/SMS links |
| Trusted Voice | Recorded in `/#setup` with `MediaRecorder` and stored in IndexedDB on the device. Never uploaded |

**Four screens:** home (one button), listening (pulsing circle, also hosts the yes/no questions), result, setup.

**Languages:** English (Indian), Hindi, Tamil, Telugu, Kannada, Malayalam, Bengali, Marathi, Gujarati, Punjabi, Odia, Assamese, Urdu. Every string the app speaks is in `src/lib/i18n.js`, in the honorific register.

## When things go wrong

| Situation | What Second Voice does |
|---|---|
| Unclear audio or garbled speech | Gemini's `clarity: "unclear"` (or browser confidence below 0.6) counts as a failure, never a guess. First failure: one gentle "please tell me once more" |
| No key, quota used up, or Gemini unreachable | Switches to the browser's own speech recogniser for the rest of the session |
| Second failure | No more "please repeat". Asks three yes/no questions: money? police/official? keep it secret? Three yeses give a **scam** verdict with no transcript |
| Still nothing understood | "I could not hear you clearly, but if someone is asking for money, hang up." Then offers the family alert anyway |
| No microphone or STT unsupported | Goes straight to the yes/no questions, answered with the buttons |
| Mixed languages | Raw code-switched transcript goes to the LLM untranslated; reply is in the dominant language |
| Wrong language detected | Switches to the language the model reports |
| No network, LLM down, or free-tier quota used up | Local keyword check (`src/lib/keywords.js`, all 13 scripts) gives a cautious offline warning, never an error screen |
| LLM says "safe" but high-risk words were heard | Raised to "suspicious" with the call-your-bank advice |
| Ambiguous or legitimate call | "suspicious", never "scam": hang up and call the number printed on the card |
| Silence after tap | After 20 s, one gentle prompt; after another 20 s, back to the button |
| Telegram fails | Says so honestly ("please call them from another phone"), and shows WhatsApp/SMS buttons if a phone number is saved in Setup |

## Privacy

- No audio is recorded or written to disk. The browser's speech engine streams audio for recognition; Second Voice never stores it.
- Transcripts live only in memory and are discarded when the session ends.
- The transcript leaves the device to the analysis function (Gemini) for the verdict, and, only after a yes, in the family alert.
- When the phone has no voice for the language, or Setup selects the online voice, each phrase the app speaks (including the verdict) is sent to Gemini TTS to be spoken.
- The Trusted Voice recording is the only stored audio, and it never leaves the device.

## Known limits

- **Speech recognition** is Gemini listening to the recording. Tested on generated elderly-style voices, including with background noise. It has **not yet been tested on real elderly speakers**; that's the next step. The browser fallback works in Chrome only and needs a network connection.
- **Voice.** Phones often lack voices for Odia, Assamese and others; then the Gemini natural voice is used, which needs internet. Gemini TTS does not support Urdu, so Urdu relies on the phone's voice. Offline *and* without a phone voice, the reply is text only. `/#setup` shows which voice will be used and has a test button.
- **Noise.** The recording uses the browser's noise suppression, and speech detection learns the room's background level. A loud TV can still keep the mic open until the 60 s cap, and unclear audio falls back to the yes/no questions.
- **Free-tier limits.** Gemini's free tier has per-day request limits (see your project in AI Studio). When they run out the app falls back to the offline keyword check. `/api/analyze` is public, so add a rate limit before sharing the URL widely.
- **Free-tier data use.** On Google's free tier, prompts may be used to improve Google's products. For real users' transcripts, switch the project to the paid tier, which does not use them.
- **Translations** were written for this prototype. Have native speakers review `src/lib/i18n.js` before real use.
- The spec allowed React Native or Flutter. This is a React web app that runs in the phone's browser, so the demo link is just a URL.

## Project layout

```
Dockerfile, docker-compose.yml   Production: `docker compose up` -> http://localhost:3000
server/         index.js (production server), router.js (API routes), analyze.js (LLM call),
                tts.js (natural voice), alert.js (Telegram), prompt.js (scam scripts)
api/            Same routes as Vercel serverless functions (optional hosting)
src/lib/        session.js (the whole flow), speech.js, tts.js, languages.js, i18n.js,
                keywords.js (offline check), yesno.js, api.js, voiceStore.js
src/screens/    Home, Listening, Result, Setup
public/demo/    transcripts.json: demo-mode transcripts and canned verdicts
eval/           cases.json: 8 test transcripts for `npm run eval`
```
