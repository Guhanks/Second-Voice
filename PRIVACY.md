# Privacy at Second Voice

Second Voice is used by elderly people at a frightening moment. This page says exactly what is kept, for how long,
and who can see it. It describes the code in this repository.

## The three rules

1. **Phone calls are never recorded.** Second Voice hears what the elder says *to it* after pressing the button. With
   **Call Guard**, it also hears a call on speaker, but only after the elder taps "Listen to my call", only while that
   screen is open (with a visible timer and a Stop button), and for at most 3 minutes. The last 20 seconds are sent to be
   checked and then dropped; nothing is saved, and the family gets a one-line summary, never the words of the call.
2. **The elder's words reach their family only after they say "yes".** "Shall I tell Priya?" comes first, every time.
3. **Partners (banks, care homes) never see words.** They see counts and the *type* of scam, and, only if the
   family agrees, whether the elder checked in today.

## What is stored, and for how long

| What | Stored? | For how long |
|---|---|---|
| The elder's voice when checking a call or checking in | **No.** Sent to Google Gemini to be understood, then dropped | – |
| Call Guard audio (a call on speaker) | **No.** Held in the phone's memory (last 30 s), sent in 20 s pieces to be checked, then dropped. Silence is never sent | – |
| A scam number a family reports | Only as a keyed hash (HMAC) plus a masked form like `+91 98XXX XX210`; the full number is never stored | 180 days after the last report |
| The words of a checked call | Only if the elder says "yes, tell my family" (as an alert) | 30 days |
| Verdict, scam type, language and seconds taken for each check | Yes, with no words | 30 days |
| Daily check-in: mood, needs help, a short note | Yes | 30 days |
| Family replies ("I'm calling you now") | Yes | 30 days |
| The family's recorded voice message for the elder | Yes | Until the family deletes it |
| Names and phone numbers the family types in | Yes | Until the family signs out or is removed |
| Sign-in tokens | Only as SHA-256 hashes | Until signed out |
| Push notification addresses | Yes | Until notifications are turned off |
| On the elder's phone: past checks (verdict, scam type, the model's one-line summary; never the transcript) | Yes, on the phone only (last 200) | Until cleared |

Old data is deleted automatically every 6 hours (`purgeOld` in `server/db.js`).

## Who sees what

| | The elder's phone | Family | Partner | Google Gemini |
|---|---|---|---|---|
| What was said on the call | ✓ | after "yes" | never | to answer |
| Verdict and scam type | ✓ | counts | counts and types | – |
| Check-in mood and note | ✓ | ✓ | never (only "checked in / needs help", if shared) | to understand it |
| Family names and numbers | ✓ | ✓ | never | never |
| A reported scam number | – | masked, with how many families reported it | masked, with counts | never |

The partner rule is enforced in the server (`server/partners.js` reads only counts and status fields) and tested by
`npm test`, which plants marked text in a call, an alert and a check-in, and fails if any of it reaches a partner response.

## Families and partners

When a family enrolls through a partner's link, they see who is offering Second Voice and a checkbox, on by default:
*"Let <partner> see <parent>'s safety status: whether they checked in today and if they need help. Never what was said on
a call."* They can turn it off at any time in Settings. Families who don't share are still protected and appear in the
partner's totals only as numbers.

## Call Guard: what the caller hears

When Call Guard hears a clear scam, the phone says a fixed, pre-written sentence to the caller in the caller's language
(*"This call sounds like a fraud. Police and banks never ask for money or an OTP over the phone."*). It is never
AI-generated text, so a caller can't make the app say something else. If the audio is unclear, it never speaks to the
caller. Families can turn this sentence off in Settings → Call Guard.

## Scam Number Network

A family can flag the number that called their parent. Every family and partner who checks that number then sees
"reported by N families". Only a keyed hash of the number is stored (so the table can't be reversed by hashing every
10-digit number), plus a masked form for display. Each family counts once per number. Demo data never mixes with real
reports: demo numbers start with 5 (no Indian mobile does) and are visible only inside demos.

## Google Gemini

Speech and call descriptions are sent to Google's Gemini API to get an answer. On Google's **free tier**, Google may use
prompts to improve its products. Before real users, switch to the **paid tier** (prompts are not used), and at scale use
Gemini on Vertex AI in the Mumbai region so data stays in India.

## India's DPDP Act 2023

The design follows its principles: a clear purpose (protect the elder), consent before sharing, minimum data, short
retention, and the family's right to remove data (sign out, delete the voice message, disconnect the phone). A formal
privacy notice and a data processing agreement for partners are needed before launch.
