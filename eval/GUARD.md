# Call Guard: live-call test

Run 2026-12-09 11:58 UTC with `npm run guard-check`.

Each call is two Gemini voices: the caller through a telephone filter (as if from a phone loudspeaker) and a worried
elder close to the microphone. They are played through Call Guard with the phone's own timing: first check 7 s in,
then 8 s after each answer, each check sending the last 20 s of audio and the notes from the previous answer.
**Synthetic calls, not real scammers or real elders.**

| | |
|---|---|
| Scam calls caught | **2 of 2** |
| Genuine calls told off (false alarm) | **0 of 2** |
| Seconds into the call when the warning started | 25 s, 11 s |

| Call | Length | Verdict | Warned at | Checks |
|---|---|---|---|---|
| ✅ call-en-son-safe | 35 s | safe (none) | – | 7s→safe, 18s→safe, 29s→safe |
| ✅ call-hi-clinic-safe | 35 s | safe (none) | – | 7s→safe, 18s→safe, 29s→safe |
| ✅ call-hi-kyc-otp | 30 s | scam (otp_upi_pin) | 25.3 s | 7s→suspicious, 22s→scam |
| ✅ call-ta-digital-arrest | 31 s | scam (parcel_drugs) | 10.8 s | 7s→scam |
