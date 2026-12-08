# Call Guard: live-call test

Run 2026-12-08 06:16 UTC with `npm run guard-check`.

Each call is two Gemini voices: the caller through a telephone filter (as if from a phone loudspeaker) and a worried
elder close to the microphone. They are played through Call Guard with the phone's own timing: first check 7 s in,
then 8 s after each answer, each check sending the last 20 s of audio and the notes from the previous answer.
**Synthetic calls, not real scammers or real elders.**

| | |
|---|---|
| Scam calls caught | **2 of 2** |
| Genuine calls told off (false alarm) | **0 of 0** |
| Seconds into the call when the warning started | 10 s, 26 s |

| Call | Length | Verdict | Warned at | Checks |
|---|---|---|---|---|
| ✅ call-hi-kyc-otp | 30 s | scam (fake_kyc) | 10.3 s | 7s→scam |
| ✅ call-ta-digital-arrest | 31 s | scam (digital_arrest) | 25.9 s | 7s→err, 23s→scam |
