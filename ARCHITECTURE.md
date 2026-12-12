# Second Voice: architecture

Second Voice is one product with three sides. They share one server and one safety rule:
**nothing anyone said leaves the elder's phone without their "yes", and partners never see words at all.**

| Side | Who | Where | What it does |
|---|---|---|---|
| **Elder app** | A parent aged 60+, any of 13 languages | `/app`, installable on the phone | One big button: "is this call a scam?" by voice. **Call Guard** ("Listen to my call") during a call on speaker. Daily check-in, call family, stories |
| **Family app** | Son, daughter, caregiver | `/family`, installable | Push alerts, reply in their own voice, flag the scam number, check a number, 1930 complaint draft, check-ins, scam guide |
| **Partner console** | A bank, insurer, care home, NGO or resident association | `/partner`, on a laptop | Enroll families, Scam Radar, Scam Number Network, safety roster (with consent), monthly impact report |

Plus a landing page (`/`) and a public impact page (`/impact`) with anonymous totals.

## 1. What runs today

```
 ┌──────────────┐   ┌───────────────┐   ┌──────────────────┐   ┌───────────┐
 │ Elder phone  │   │ Family phone  │   │ Partner console  │   │ Landing,  │
 │ /app         │   │ /family       │   │ /partner         │   │ /impact   │
 └──────┬───────┘   └──────┬────────┘   └────────┬─────────┘   └─────┬─────┘
   16 kHz WAV,             │ member token        │ partner token     │ public
   device token            │                     │                   │
        ▼                  ▼                     ▼                   ▼
 ┌──────────────────────────────────────────────────────────────────────────┐
 │ Node 24 server  (server/index.js → server/router.js: one route table,     │
 │                  per-IP rate limits, Bearer tokens stored as SHA-256)    │
 │                                                                          │
 │  listen.js / analyze.js ──► gemini.js ──► Google Gemini                  │
 │     one call: speech → transcript, language, clarity, verdict            │
 │     model chain 3.6 Flash → 3.8 Flash → 3.5 Flash-Lite                    │
 │  Safety in code (finishVerdict in analyze.js), only ever raising risk:   │
 │     authority floor: a "bank / police / government" caller is never      │
 │     "safe"; number floor: a number said in the call that 3+ families     │
 │     reported is never "safe"; keyword floor + offline check (phone).     │
 │     Each rule's result goes into the tech trace (?debug=1).              │
 │  households.js   families, phones, alerts, replies, family voice         │
 │  checkin.js      daily check-in, missed-check-in job (every 5 min)       │
 │  partners.js     partners, enrollment codes, overview, radar, roster     │
 │  stories.js · tts.js · report.js (1930 complaint draft) · demo data      │
 │  live.js         Server-Sent Events: household · device · org channels   │
 │  push.js         Web Push (VAPID) ──► FCM / Apple / Mozilla push         │
 └───────────────────────────────┬──────────────────────────────────────────┘
                                 ▼
          SQLite (node:sqlite, built into Node), data/second-voice.db
          alerts, replies, check-ins and check events are deleted after 30 days (purgeOld, every 6 h)
```

**No runtime services besides Gemini.** The only npm package the server needs is `web-push`. Push notifications
are free (no SMS, no WhatsApp API). Live updates are plain HTTP (Server-Sent Events).

### One scam check, end to end

1. The elder taps the button. The phone records with noise suppression, detects speech by level, stops after 3 s of
   silence, and sends a 16 kHz WAV to `POST /api/listen`.
2. Gemini hears it and returns transcript, language, clarity and verdict in one call (about 3–4 s).
   `clarity: unclear` leads to "please say it once more", then three yes/no questions.
3. The server raises "safe" to "be careful" if the caller claimed to be a bank, police or government.
4. The phone speaks the answer in the elder's language and shows it in large text.
5. The phone reports the check: **verdict, scam type, language, seconds taken. Never the words.**
   (`POST /api/device/check`). If the household was enrolled by a partner, the partner's console updates live.
6. "Shall I tell Priya?" Only on "yes": the alert (with the elder's words) is stored and pushed to every family
   phone; the partner only learns that *an* alert was sent.
7. The family replies ("I'm calling you now"); it is spoken on the elder's phone within a second.

### Golden hour: when the code has already gone

```
 scam verdict (a normal check or Call Guard)
   ─► "Did you already give them an OTP, PIN or bank details, or install an app?"  (tap only after Call Guard)
   no  ─► the usual consent → family alert → family voice
   yes ─► POST /api/device/at-risk (anonymous: scam type only) → partner "Money at risk" count, live
        ─► every step's audio fetched now (the last step switches the internet off)
        ─► "Your money may be at risk. Shall I tell {name} right now?" → alert with moneyAtRisk:
             urgent push (stays on screen), pulsing card, 1930 complaint written without asking
        ─► spoken and on screen: 1 cut the call · 2 no more codes, no bank app ·
             3 with {name} (only if the alert really went) or alone: call the bank and 1930 ·
             4 switch off mobile data and Wi-Fi
        ─► the family voice is skipped: the steps matter more than comfort right now
```

`afterVerdict` in `session.js`; `recordAtRisk` (households.js), `alerts.urgent`, `buildReport` (report.js).

### Phone helpline (simulator): elders on a basic phone

```
 production (not built):  toll-free number ─► telephony provider / bank SIP trunk ─► audio + keypad (DTMF) + caller ID
 simulator (built, /ivr): laptop mic ─► telephoneLine(): 8 kHz, ~300 Hz high-pass, 8-bit mu-law
                          keypad buttons ─► 1 yes · 2 no · # done speaking
                          caller picked from the demo partner's elders (stands in for caller ID)
   │
   ▼ the same pipeline as the app
 POST /api/listen (describe) ─► verdict + keyword floor ─► spoken back on the "call"
   AI down or unclear twice ─► q1–q3 on the keypad
 POST /api/partner/ivr/check     ─► events (source 'ivr') ─► Scam Radar, live feed "phone helpline"
 scam: "already gave a code?" 1 ─► /api/partner/ivr/at-risk ─► Money at risk
 "tell your family?" 1           ─► /api/partner/ivr/alert ─► the same alert path (push + live), source 'ivr', urgent if at risk
```

`src/ivr/Helpline.jsx`, `server/ivr.js`, `telephoneLine` in `audio.js`. Demo partners only (`403 demo_only`
otherwise), and only their own households (`404 unknown_caller`): a real partner can never send a family alert.
The helpline says "your family", never a name: like the rest of the partner side, it never learns family details.

### Tech trace (`/app?debug=1`): the logic behind one verdict, for mentors

```
 gemini.js generateJson ─► race: every model asked (first · hedge · fallback), when, for how long, how it ended
                           (won · cancelled · timeout · overloaded · rate_limited · …); returned with failures too
 analyze.js finishVerdict ─► authority_floor, number_network (numbersIn → checkNumber: masked only, never stored),
                           clarity_gate; the AI's own risk next to the final one; costInr (src/lib/cost.js)
 phone: api.js / session.js ─► keyword_floor score and hits, recording size, round trip, every failed AI try
 Result.jsx ─► TechTrace.jsx, only where /app?debug=1 was opened once (src/lib/debug.js; ?debug=0 turns it off)
```

The paired phone sends its device token with `/api/listen` and `/api/analyze` (optional: an unpaired phone, or a
stale token, still gets its answer). It only decides which Scam Number Network reports a number said in the call is
checked against, so demo numbers stay inside demos. The helpline's log shows the same race and rules in one line.

### Call Guard: stopping a scam while the call is still on

```
 elder taps "Listen to my call" (call on speaker)
   │  recorder.startStream(): mic open, last 30 s kept in memory, visible timer + Stop
   ▼
 first at 5 s, then 6 s after each answer, if someone spoke:  last 20 s WAV + notes ──► POST /api/listen?mode=callguard
   │     Gemini hears both voices (caller through the loudspeaker, elder close by) and returns
   │     risk, scam type, caller language, who the caller claims to be, what they want, new notes
   │     server: unclear audio is never "scam"; "bank/police/government" caller never "safe"
   ▼
 scam ─► mic switched off first (the warning below is never heard back as call audio)
        ─► phone buzzes, screen turns red: END THE CALL
        ─► fixed sentence TO THE CALLER in the caller's language (i18n, never AI text; family can turn off)
        ─► the verdict TO THE ELDER in theirs + "end the call now"
        ─► same consent, but only a TAP answers it (the caller may still be on speaker)
        ─► family alert (summary only, marked "heard live") → family voice
 safe / be careful after 3 min or Stop ─► spoken advice; nothing is kept
```

`callGuard.js` (flow, timing in `GUARD`), `recorder.js` (`startStream`), `listen.js` (`callguard` mode),
`prompt.js` (`CALLGUARD_PROMPT`). If the phone gives the app pure digital silence during a call (some phones block
the microphone in calls), it says so and suggests describing the call afterwards. Tested by `npm run guard-check`
(two-voice synthetic calls, measuring seconds into the call until the warning) and `scripts/e2e/guard.mjs`.

### Scam Number Network: the moat

A family flags the number that called (`POST /api/family/numbers`); every family and partner who checks it sees
"reported by N families" (`GET /api/family/numbers/check`, `/api/partner/numbers`). Stored as an HMAC keyed with a
per-server secret plus a masked form; one report per household per number; forgotten 180 days after the last report.
Under 3 families a number shows as "not yet confirmed" (one report is a warning, not proof). Official toll-free (1800)
and shared-cost (1860) lines can't be flagged, so nobody can poison a real bank's helpline. On the partner's Scam Radar,
a scam type counts only for calls judged a scam: "be careful" calls get their own row, since their type is a guess.
Every new family makes the network more useful for every other one. Next step (roadmap): a native Android
`CallScreeningService` that checks the network before the phone even rings, and blocks confirmed numbers (3+ families).
The server side is built: the paired phone can already ask `GET /api/device/numbers/check`.

### Who can see what

| Data | Elder phone | Family | Partner | Google (Gemini) |
|---|---|---|---|---|
| The elder's voice | records it | never | never | hears it to answer; not stored by us |
| What was said (transcript) | yes | **only after the elder says yes** | **never** | yes, to answer |
| Verdict, scam type, language, time | yes | counts | counts and types | – |
| Check-in mood and note | yes | yes | **only "checked in / needs help", only if the family shares** | heard to understand |
| Family names and numbers | yes | yes | **never** | never |

Enforced in code (`server/partners.js` selects only counts and status fields) and checked by `npm test`
("partner never sees call words, summaries, notes or phone numbers").

### Hosting

| | Where | Why |
|---|---|---|
| Stage demo | The laptop, `docker compose up`, a free Cloudflare tunnel for HTTPS on phones | Data persists; nothing to wake up |
| Public link | Render free plan (`render.yaml`, same Dockerfile) | Free, no card. Sleeps after 15 min idle; disk resets on restart, so the demo buttons rebuild demo data |

## 2. At national scale (designed, not built)

| Part | Today | At scale |
|---|---|---|
| API | One Node process | Stateless containers behind a load balancer (Cloud Run or Azure Container Apps), autoscaled |
| Data | SQLite file | Managed Postgres in India, partitioned by partner; a read replica for partner analytics |
| Live updates | In-memory channels | Redis pub/sub so any server can reach any phone; push and missed-check-in jobs move to a queue |
| Family voice | SQLite blob | Object storage with 30-day lifecycle rules |
| AI | Gemini API key | Gemini on **Vertex AI, Mumbai region**: data stays in India (our choice, for trust), paid tier (prompts not used for training), model fallback and response caching |
| Partners | One token per admin | Company sign-in (SSO), roles, audit log, data processing agreement |
| Phones | Installable web app | Play Store wrapper (TWA) with Android `CallScreeningService`, checking the Scam Number Network before the phone rings. Feature phones: an open-source telephony bridge (Asterisk or LiveKit SIP, no licence fees) on a number a partner already owns (a bank's or helpline's SIP trunk). The software is free; the phone line itself always comes from a licensed carrier |
| Safety | Prompt + code floors | The same, plus a red-team set that runs on every prompt change |

**Cost per check** is measured, not guessed: `npm run eval` reads Gemini's token counts for every call and prices them
at Google's published rates. See [eval/RESULTS.md](eval/RESULTS.md).

## 3. Data model (SQLite, `server/db.js`)

| Table | Holds | Kept |
|---|---|---|
| `households` | elder's name (what the family calls them), language, check-in time, text size, partner + share choice | until the family deletes it (Settings → Delete everything) |
| `members` | family member name, phone, token hash | until the household is deleted |
| `devices` | the elder's phone(s): token hash, last seen | until disconnected |
| `alerts`, `replies` | an alert the elder agreed to send, and family replies | 30 days |
| `checkins` | mood, needs-help flag, short note | 30 days |
| `events` | anonymous check events: verdict, scam type, language, seconds | 30 days |
| `voices` | the family's recorded message for the elder | until deleted |
| `push_subs` | Web Push endpoints of family phones | until unsubscribed |
| `orgs`, `org_admins`, `org_codes` | partners, their admins (token hash), enrollment codes (90 days) | until removed |
| `scam_numbers`, `scam_number_reports` | reported scam numbers: HMAC + masked form; one report per household | 180 days after the last report |
| `stories`, `kv` | cached stories; server settings (push keys) | – |

## 4. API surface (`server/router.js`)

| Caller | Routes |
|---|---|
| Anyone | `GET /api/health`, `POST /api/listen`, `/api/analyze`, `/api/tts`, `GET /api/impact`, `GET /api/stories/next`, `GET /api/partner/code/:code` |
| Elder phone (device token) | `/api/device/pair`, `profile`, `check`, `checkin`, `voice`, `events` (live), `numbers/check`, `POST /api/alert` |
| Family (member token) | `/api/family/household`, `state`, `pair-code`, `invite`, `alerts/:id` (+ `seen`, `resolved`, `report`, `reply`), `push`, `voice`, `events` (live), `demo`, `numbers` (report), `numbers/check` |
| Partner (partner token) | `/api/partner/org`, `demo`, `overview`, `radar`, `roster`, `report`, `enroll`, `events` (live), `numbers`, `numbers/check`, `warn` (spoken warning to every enrolled elder) |

Plus `DELETE /api/family/household` (family: delete everything). Tokens are accepted only in the `Authorization`
header, never in a URL.

Rate limits per caller IP (`server/limits.js`, in memory; Redis at scale): AI routes 30/min, 300/day and 6 at once
(30 at once in total); sign-ups 10/min; alerts and check reports 20/min; other POSTs 240/min (GETs are not limited). All can be raised by env (render.yaml does, for the finale). Behind a proxy the
caller's IP is the entry the proxy appended to `X-Forwarded-For` (`TRUST_PROXY` hops from the right), so a forged
header can't dodge the limits. The public impact numbers count only checks from phones paired with a real family.

## 5. Tests

| Command | What |
|---|---|
| `npm test` | Over 200 checks, no keys or network: audio, speech detection, consent parsing, safety floors, households, pairing, alerts, check-ins, partner privacy, Call Guard flow (fake mic and AI), Scam Number Network, demo data |
| `npm run make-calls`, `npm run guard-check` | Two-voice synthetic phone calls (`eval/calls.json`) played through Call Guard with the phone's timing; writes `eval/GUARD.md` |
| `npm run eval [-- --audio]` | A set of 42 call descriptions in 13 languages and recorded voice clips through real Gemini; writes `eval/RESULTS.md` |
| `node scripts/e2e/partner.mjs` | Three screens in Chrome: partner, family, elder (real voice clip, real Gemini) |
| `node scripts/e2e/family.mjs` | Family and elder phone, onboarding to check-in |
| `node scripts/e2e/ivr.mjs` | Phone helpline in Chrome: a Tamil scam WAV as the caller, sent as 8 kHz audio; keypad answers; urgent family alert marked "called the helpline"; partner feed |
| `node scripts/e2e/guard.mjs` | Call Guard in Chrome: a Hindi scam call plays into the mic; red screen, warning, consent, live family alert |
| `node scripts/e2e/numbers.mjs` | Scam Number Network: partner and family check numbers; a family flags one; the partner sees it live |
