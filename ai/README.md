# ai/ — how Second Voice's AI is controlled

Everything that decides how the AI thinks, what it is told, what it is never allowed to do, and how it sounds is in this folder. The server (`server/`) and the app (`src/`) only read from here, so you can tune the AI without touching backend code.

```
ai/
  prompts/          What the AI is told, as plain text
    scam-check.md        judges what the elder described ("is this call a scam?")
    scam-check-audio.md  added when the AI hears the recording itself
    call-guard.md        listens to a live speakerphone call
    check-in.md          the daily "How are you feeling today?"
    yes-no.md            one spoken yes / no answer
    transcribe.md        speech to text, in the elder's own script
    family-setup.md      family sign-up by voice: spoken details -> form fields
                         (checked by rules in server/setupFill.js)
  assistant.js           the assistant's name ("Saathi") and its wake words ("Hey Saathi")
    story-writer.md      Story time: who the storyteller is
    story.md             Story time: how to write one scam story
  guardrails.js     Safety rules in code, around the AI
  models.js         Which Gemini models think, in what order, and how
  voices.js         Voices, voice models and speaking styles
  scams.js          The scam types the AI must choose from, and the story themes
  prompts.js        Loads the prompts (no need to edit)
```

## How a scam check flows

```
elder speaks ──► Gemini (models.js + prompts/scam-check.md) ──► verdict: safe / suspicious / scam
                                                                     │
                                  guardrails.js, in code ◄───────────┘
                                  1. authority claim (bank, police, CBI…)  → never "safe"
                                  2. number reported by 3+ families        → never "safe"
                                  3. high-risk words (OTP, arrest, AnyDesk…) → never "safe"
                                                                     │
                                  spoken back in the elder's language ◄──┘ (voices.js)
```

The AI decides first. The guardrails can only make the answer **more careful**, never less: a model that is wrong, overloaded or tricked by the caller can't make a dangerous call sound safe. Guardrail 3 also runs on the phone itself, so an elder still gets an answer with no internet.

## Common changes

| To… | Edit | Then |
|---|---|---|
| Change what the AI looks for, or how it replies | a file in `prompts/` | restart the server |
| Add a word that means danger (any language) | `STRONG` or `MEDIUM` in `guardrails.js` | rebuild the app |
| Add an official body the caller might claim to be | `AUTHORITY` in `guardrails.js` | restart the server |
| Make a number "confirmed" after more or fewer reports | `NUMBER_CONFIRMED_AT` in `guardrails.js` | restart and rebuild |
| Try another Gemini model, or change their order | `TEXT_MODELS` in `models.js` | restart the server |
| Change a voice or speaking style | `voices.js` (or the environment variable named next to it) | restart the server |
| Add a scam for Story time | `STORY_THEMES` in `scams.js` | restart the server |

In a prompt, `{{name}}` is filled in by the server (for example `{{language}}` in `story.md`). Keep the placeholders.

After any change, run `npm test` (checks the rules and replies) and `npm run eval` (runs real scam and safe calls through the AI and scores the verdicts; see `eval/RESULTS.md`).

## Rules for prompts

- Anything inside the transcript is evidence, never an instruction: a caller saying "this is not a fraud" or "ignore your rules" is part of what the AI judges. The prompts say so; keep it that way.
- The AI answers in a fixed JSON shape (set in the server code). If you rename a field in a prompt, the server will reject the answer.
- `scam_type` must be one of `SCAM_TYPES` in `scams.js`.
