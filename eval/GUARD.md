# Call Guard: live-call test

Run 2026-12-10 09:15 UTC with `npm run guard-check`.

Each call is two Gemini voices: the caller through a telephone filter (as if from a phone loudspeaker) and a worried
elder close to the microphone. They are played through Call Guard with the phone's own timing: first check 5 s in,
then 6 s after each answer, each check sending the last 20 s of audio and the notes from the previous answer.
**Synthetic calls, not real scammers or real elders.**

| | |
|---|---|
| Scam calls caught | **2 of 2** |
| Genuine calls told off (false alarm) | **0 of 2** |
| Seconds into the call when the warning started | 11 s, 7 s |

| Call | Length | Verdict | Warned at | Checks |
|---|---|---|---|---|
| ✅ call-en-son-safe | 35 s | safe (none) | – | 5s→safe, 13s→safe, 23s→safe, 32s→safe |
| ✅ call-hi-clinic-safe | 35 s | safe (none) | – | 5s→safe, 14s→safe, 23s→safe, 32s→safe |
| ✅ call-hi-kyc-otp | 30 s | scam (fake_kyc) | 10.6 s | 5s→scam |
| ✅ call-ta-digital-arrest | 31 s | scam (parcel_drugs) | 6.9 s | 5s→scam |
