# Second Voice

**A second opinion for anyone being talked out of their money.**

Scam callers posing as police, CBI, customs or bank officials talk elderly Indians into transferring their savings. The whole crime happens inside a conversation, and its key instruction is always the same: *"Do not hang up. Do not tell your family."*

Second Voice is one big button. The elder presses it and describes what is happening, in their own language. Within seconds it answers **aloud, in that language**: is this a scam, one fact that proves it, and one thing to do. Then it asks *"Shall I tell Priya?"*. If they say yes, the daughter's phone buzzes, and her reply ("I'm calling you now") is spoken on her parent's phone.

**Call Guard** works *during* the call. With the call on speaker, the elder taps **"Listen to my call"**. Second Voice hears both voices, and the moment the caller runs a scam script the screen turns red. It tells the caller off **in the caller's language**, and tells the elder, in theirs, to hang up. It listens only while that screen is open and saves nothing.

**Golden hour**: catching a scam is not enough if the code has already gone. After every scam verdict Second Voice asks one more question: *"Did you already give them an OTP code, a PIN or bank details, or install an app they asked for?"* On a yes, the family alert goes out marked **urgent** (pulsing red, with the 1930 complaint already written), and only then does the elder hear four steps: cut the call, share nothing more and keep out of the bank app, call the bank and 1930 (with the family, if they were told), and last, switch off mobile data and Wi-Fi. The partner console counts these as **Money at risk**, a count only. The 1930 button stays a demo that does not dial.

**Phone helpline (simulator)**: for elders on a basic phone. In a demo partner's console, **Test the phone helpline** opens `/ivr`, a keypad phone in the browser. The caller speaks; the audio is cut to telephone quality (8 kHz, 8-bit μ-law) and goes to the same `/api/listen`; answers are keypad presses (1 yes, 2 no, # done). The verdict, the golden-hour question, the family alert (marked "called the helpline") and the Scam Radar are the real ones. **Not built:** the phone line itself. In production a partner's toll-free number reaches a telephony provider or the bank's SIP trunk, which streams the audio and keypad presses to the same API. Demo partners only; nothing dials out.

**Scam Number Network**: the family flags the number that called. From then on, every family and partner who checks that number sees *"reported by 9 families"*. Every family that joins makes everyone safer.

**One product, three sides:**

| | Who | What |
|---|---|---|
| **Elder app** (`/app`) | A parent aged 60+, in any of 13 Indian languages | Scam check by voice, **Call Guard** during a call, daily check-in, "call my family", stories like the radio |
| **Family app** (`/family`) | Son, daughter, caregiver | Free push alerts, voice replies, **flag / check a scam number**, a 1930 complaint draft, check-ins, scam guide |
| **Partner console** (`/partner`) | Banks, insurers, care homes, NGOs, resident associations | Enroll families, **Scam Radar** (what's rising this week), **Scam Number Network**, safety roster with consent, impact report |

Free for elders and families. Partners pay per protected elder (pilot pricing: free 90 days, then ₹10 per elder per month for banks and insurers, ₹1,500 per site for care homes and NGOs).

> Built hands-free with Wispr Flow.

---

## Run it

```bash
docker compose up --build
```

Open **http://localhost:3000**. It starts with no `.env`; features that need a key fall back safely. With a free Gemini key in `.env` (see below), everything works.

Without Docker: `npm install && npm run build && npm start`, or `npm run dev` for development (http://localhost:5173).

**Try each side in 10 seconds:**

- **`/partner` → "See a demo partner"**: a made-up co-operative bank with 40 elders and a month of activity.
- **`/family` → "See a demo family"**: Appa, a fresh scam alert in his own Tamil words, a week of check-ins.
- **`/app?demo=1`**: tap the big button; a canned Tamil call runs through the whole flow.
- **`/app?presenter=1`** (once, on the stage phone): holding the big button for 1.5 s runs a canned scam call, a
  backup if the room is too loud. Off on every other phone; `?presenter=0` turns it off again.
- **`/app?debug=1`** (once, on a phone you hand to a mentor): every verdict gets a **Tech trace** under it. It shows
  the model race (which model was asked first, when the hedge fired, which won, which timed out), each safety rule
  in code and whether it fired, the Scam Number Network lookup, the phone's keyword check, timings, and the cost at
  Google's paid price. When the AI fails, it shows the failed race and what answered instead. Never on an elder's
  phone; `?debug=0` turns it off.
- **Call Guard**: on the elder app tap **"Listen to my call"** and play `eval/calls/call-hi-kyc-otp.wav` from a laptop next to the phone (a fake "SBI" caller asking for an OTP).
- **Number check** in any demo: `+91 55500 12345` shows "reported by 9 families" (a demo-only number; real Indian mobiles never start with 5).

**On phones** the microphone and push notifications need HTTPS: use the live link, or a free tunnel
(`npx cloudflared tunnel --url http://localhost:3000`). Pair the elder's phone by scanning the QR code in the Family app.

## Keys (all optional)

Copy `.env.example` to `.env`:

| Variable | Used for | Without it |
|---|---|---|
| `GEMINI_API_KEY` | Hearing the elder and judging the call (server-side only). Free key from [Google AI Studio](https://aistudio.google.com/apikey) | Browser speech recognition + offline keyword check give a cautious warning |
| `GEMINI_MODEL` | A model to try first | `gemini-3.6-flash` → `gemini-3.8-flash` → `gemini-3.5-flash-lite` |
| `GEMINI_TTS_MODEL` / `GEMINI_TTS_VOICE` | The natural voice when a phone has none for the language | `gemini-3.8-flash-lite-tts`, voice `Sulafat` |
| `GEMINI_STORY_TTS_MODEL` / `GEMINI_STORY_VOICE` / `GEMINI_CALLER_VOICE` | Story time: each story voiced once as a radio play (storyteller + scam caller) and kept | `gemini-3.8-flash-tts`, `Sulafat`, `Orus` |
| `GEMINI_API_KEYS` | Optional. More Gemini keys, comma-separated; when one key's quota is used up the next takes over (`server/keys.js`) | none |
| `GROQ_API_KEY` | Optional. Last resort when every Gemini key is used up: Whisper (speech-to-text) + gpt-oss (verdict), same guardrails (`server/groq.js`) | none |
| `SARVAM_API_KEY` / `SARVAM_MODEL` / `SARVAM_SPEAKER` | Optional. Sarvam Bulbul voices the 11 Indian languages it supports (not Assamese or Urdu), including Story time; Gemini TTS answers if it fails | off; `bulbul:v3`, Sarvam's default speaker |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | Pin the push-notification keys (needed on hosts whose disk resets) | Generated on first start and stored in the database |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Optional extra alert channel. The bot only writes to chats listed here or in `TELEGRAM_ALLOWED_CHAT_IDS`; reading replies back needs `TELEGRAM_REPLIES=on` (single-family installs only) | Not used; the Family app's push alerts are the main channel |
| `TRUST_PROXY` | How many proxies sit in front (Render, a tunnel), to find the caller's IP for rate limits | 1 if the direct peer has a private address, else 0 |
| `AI_DAILY_PER_IP` | AI checks per IP per day | 300 (0 = no daily limit; this machine is exempt) |
| `ALLOW_EMERGENCY_CALLS` | `true` lets the 1930 button really dial | The 1930 button is disabled (safe for testing and demos) |

The browser never sees a secret. Never commit `.env` or put it in a zip you share; if a key ever leaves your machine,
rotate it (Google AI Studio → API keys; Telegram: @BotFather → `/revoke`).

## Security

- **Sign-in tokens** are random 256-bit values, stored only as SHA-256 hashes, and sent only in the `Authorization`
  header, never in a URL (live updates and audio are fetched with the header too).
- **Rate limits** per caller IP (`server/limits.js`): AI 30/min, 300/day and 6 at once; sign-ups 10/min; alerts and
  check reports 20/min. The IP is read from the proxy's own `X-Forwarded-For` entry, never the part a caller can forge.
- **Headers** on every response: a strict Content-Security-Policy (same-origin only), `nosniff`, `no-referrer`,
  no framing, microphone for this site only (`server/index.js`, `vercel.json`).
- **Deletion:** Family → Settings → Delete everything removes the household and all its data at once (see
  [PRIVACY.md](PRIVACY.md)).
- **Known gap:** tokens live in the browser's `localStorage`, so an XSS bug could read them. React escapes all text and
  the CSP blocks other scripts; moving to `HttpOnly` cookies (with CSRF protection) is on the list before launch.

## Deploy

- **Render (free):** New → Blueprint → this repo. `render.yaml` runs the same Dockerfile. Enter `GEMINI_API_KEY` and the two VAPID keys (`npx web-push generate-vapid-keys`). The free plan sleeps after 15 min idle and resets its disk on restart; the demo buttons rebuild demo data in a second.
- **Anywhere with Docker:** `docker compose up -d`; data lives in the `sv-data` volume.

## Tests

```bash
npm test                          # 200+ checks, no keys or network
npm run eval                      # a set of 42 call descriptions in 13 languages through real Gemini → eval/RESULTS.md
npm run eval -- --audio           # + recorded voice clips (clean and noisy) through /api/listen
node scripts/e2e/partner.mjs      # three screens in Chrome: partner, family, elder (real voice clip)
node scripts/e2e/family.mjs       # family + elder phone: onboarding, pairing, alert, reply, check-in
npm run make-calls && npm run guard-check   # two-voice phone calls through Call Guard → eval/GUARD.md
node scripts/e2e/guard.mjs        # Call Guard in Chrome: a Hindi scam call plays into the mic
node scripts/e2e/numbers.mjs      # Scam Number Network: flag, check, partner sees it live
```

The browser tests need Chrome and the app running (`npm run build && node --env-file=.env server/index.js`).
**Results:** [eval/RESULTS.md](eval/RESULTS.md): scams missed, false alarms, time to verdict and the measured cost per check.

## Read more

- **[ARCHITECTURE.md](ARCHITECTURE.md)**: how it works today, who sees what, the data model, the API, and how it scales.
- **[PRIVACY.md](PRIVACY.md)**: what is stored, for how long, and who can see it.

## When things go wrong

| Situation | What Second Voice does |
|---|---|
| Unclear audio or garbled speech | Gemini rates `clarity: unclear`; that counts as a failure, never a guess. First: "please tell me once more" |
| Second failure | Three yes/no questions: money? police or official? keep it secret? Three yeses give a **scam** verdict |
| No key, quota used up, Gemini down, or no network | Browser speech recognition, then the offline keyword check (all 11 scripts of the 13 languages): a cautious warning, never an error screen |
| Gemini says "safe" but the caller claimed to be a bank, police or government | Raised to "be careful" in code: hang up and call the number printed on your card |
| Genuine-sounding call | "Be careful", never "scam" |
| No family phone reachable | The alert is stored and the elder is told honestly to call from another phone |
| No check-in by the set time | Every family member gets one notification that day |
| Call Guard hears unclear audio | Never tells the caller off; keeps listening, then "I could not hear the call clearly" |
| The phone blocks the microphone during calls | Call Guard notices the pure digital silence within 5 s and says so: "after the call, press the big button and tell me" |

## Speed on a busy free tier

`server/gemini.js` asks one model at a time, with a chain of fallbacks. If the first model hasn't answered after a few
seconds (4 s for Call Guard, 3.5 s for a yes/no, 5 s otherwise), the next model is asked **in parallel** and the first
good answer wins ("hedged requests"). A model that was overloaded, timed out or was overtaken sits out for 90 s, so
the next request goes straight to the model that is answering today. On a congested day (10 Dec) this took Call Guard
checks from 8–12 s to 2–3.5 s in our `npm run guard-check` runs. It can't help once **every** model's free quota is used up: for the stage, a paid key
removes that limit: about ₹0.31 per text check and ₹0.43 per voice check on 3.6 Flash (`eval/RESULTS.md`). A
full 3-minute Call Guard session is up to ~20 checks, so a few rupees: route Call Guard to Flash-Lite (about a
quarter of the price) before charging ₹10 per elder per month at scale.

## Known limits

- **Call Guard on the same phone as the call** depends on the phone: many Android phones give apps silence from the
  microphone during a call. It works when the call is on speaker on another phone or a landline in the same room, and
  the app says honestly when the phone blocks it. A native Android app (roadmap) can do more.
- **Not yet tested with real elderly speakers.** Accuracy numbers come from call descriptions we wrote and Gemini-voiced clips (some with background noise). That's the next step.
- **Translations** were written for this prototype; native speakers should review them. `npm run i18n-review -- ta`
  (or any language code) prints every line the elder hears, English beside the translation, numbered, ready to paste
  into WhatsApp for a native speaker to correct.
- **Free tier:** Gemini's free tier has daily limits and may use prompts to improve Google's products. Real users need the paid tier (see the cost per check in `eval/RESULTS.md`).
- **iPhone push** works only after "Add to Home Screen" (iOS 16.4+).
- This is a web app that installs to the home screen, not a store app.

## Project layout

```
ai/            how the AI is controlled: prompts/ (plain-text prompts), guardrails.js (safety rules
               in code), models.js, voices.js, scams.js. See ai/README.md
server/        index.js (server), router.js (all API routes), gemini.js, listen.js, analyze.js, prompt.js,
               households.js, checkin.js, partners.js, partnerDemo.js, demo.js, push.js, live.js, report.js,
               stories.js, tts.js, db.js (SQLite schema and retention)
src/           Root.jsx (routing), App.jsx + screens/ (elder app), family/ (Family app),
               partner/ (Partner console), landing/ (landing + impact), lib/ (session flow, recorder,
               audio, i18n, keyword check, API clients)
scripts/       selftest.mjs, eval.mjs, make-audio-cases.mjs, listen-check.mjs, e2e/ (browser tests)
eval/          cases.json + suite.json (42 test calls), audio/ (voice clips), RESULTS.md
public/        service worker, app manifests, icons
api/           Older serverless wrappers for the Round 2 scam check (optional; the full app needs the Node server)
```
