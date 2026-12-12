# Second Voice: evaluation results

Run 2026-12-08 04:38 UTC with `npm run eval -- --audio`.

**Read this honestly:** the call descriptions were written by us (not yet reviewed by native speakers) and the
voice clips are Gemini TTS acting as a worried elder, half of them with background noise added. Real elderly
voices are the next test. "Be careful" counts as protecting the elder: they are told to hang up and check.

## Call descriptions (text)

| | |
|---|---|
| Cases | 36 checked (20 scams, 16 genuine calls), 13 languages; 6 more not answered because the free tier was busy (re-run later) |
| **Scams missed** (rated "safe") | **0 of 20** |
| Scams rated "scam" | 20 of 20 (the other 0 were told "be careful") |
| **False alarms** (genuine call rated "scam") | **0 of 16** |
| Scam type right | 15 of 15 |
| Passed as expected | 36 of 36 |
| Time to verdict | 4.6 s median, 11.1 s at the 90th percentile (includes network) |
| Tokens per check | 1550 in, 149 out (incl. thinking) |
| **Cost per check** | **₹0.310** on gemini-3.6-flash at the paid price from 1 Jan 2027 (free tier today) |

<details><summary>Every case</summary>

| Case | Language | Expected | Got | Type | Time |
|---|---|---|---|---|---|
| ✅ scam-ta-digital-arrest | Tamil | scam | scam | parcel_drugs | 1.6 s |
| ✅ scam-hi-cbi-video | Hindi | scam | scam | digital_arrest | 2.1 s |
| ✅ scam-en-anydesk-refund | English | scam | scam | remote_access_app | 2.2 s |
| ✅ scam-bn-grandson | Bengali | scam | scam | relative_in_trouble | 1.8 s |
| ✅ scam-mr-electricity | Marathi | scam | scam | electricity_disconnection | 2.0 s |
| ⚠️ legit-en-bank-txn-check | English | suspicious | 504 upstream_unreachable |  | 8.1 s |
| ✅ legit-hi-clinic | Hindi | safe / suspicious | safe | none | 1.6 s |
| ✅ legit-ta-delivery | Tamil | safe / suspicious | safe | none | 1.5 s |
| ✅ scam-te-kyc-otp | Telugu | scam | scam | fake_kyc | 1.7 s |
| ✅ legit-te-grandson | Telugu | safe / suspicious | safe | none | 1.3 s |
| ✅ scam-te-electricity | Telugu | scam | scam | electricity_disconnection | 4.1 s |
| ✅ scam-kn-lottery | Kannada | scam | scam | lottery_prize | 3.7 s |
| ✅ scam-kn-upi-pin | Kannada | scam | scam | otp_upi_pin | 8.2 s |
| ✅ legit-kn-hospital | Kannada | safe / suspicious | safe | none | 7.8 s |
| ⚠️ scam-ml-digital-arrest | Malayalam | scam | 504 upstream_unreachable |  | 46.2 s |
| ✅ legit-ml-gas | Malayalam | safe / suspicious | safe | none | 5.9 s |
| ✅ scam-ml-investment | Malayalam | scam | scam | investment_or_job | 4.6 s |
| ✅ scam-gu-relative | Gujarati | scam | scam | relative_in_trouble | 26.5 s |
| ✅ legit-gu-fd | Gujarati | safe / suspicious | suspicious | none | 7.6 s |
| ⚠️ scam-gu-anydesk | Gujarati | scam | 504 upstream_unreachable |  | 37.3 s |
| ✅ scam-pa-parcel | Punjabi | scam | scam | parcel_drugs | 9.5 s |
| ✅ legit-pa-daughter | Punjabi | safe / suspicious | safe | none | 8.0 s |
| ✅ scam-pa-electricity-app | Punjabi | scam | scam | electricity_disconnection | 6.4 s |
| ⚠️ scam-or-atm-otp | Odia | scam | 504 upstream_unreachable |  | 10.5 s |
| ✅ legit-or-son | Odia | safe / suspicious | safe | none | 4.3 s |
| ✅ scam-or-lottery | Odia | scam | scam | lottery_prize | 11.1 s |
| ✅ scam-as-digital-arrest | Assamese | scam | scam | digital_arrest | 8.1 s |
| ✅ legit-as-granddaughter | Assamese | safe / suspicious | safe | none | 4.5 s |
| ✅ scam-as-refund-otp | Assamese | scam | scam | refund_cashback | 1.8 s |
| ✅ scam-ur-grandson | Urdu | scam | scam | relative_in_trouble | 23.4 s |
| ✅ legit-ur-clinic | Urdu | safe / suspicious | safe | none | 5.3 s |
| ⚠️ scam-ur-kyc | Urdu | scam | 503 overloaded |  | 24.5 s |
| ✅ scam-en-trai | English | scam | scam | fake_authority | 3.3 s |
| ✅ legit-en-fraud-check | English | suspicious / safe | suspicious | none | 1.8 s |
| ✅ legit-en-garbled | English | safe / suspicious | safe | none | 4.7 s |
| ✅ scam-hi-electricity | Hindi | scam | scam | electricity_disconnection | 4.7 s |
| ✅ legit-hi-son | Hindi | safe / suspicious | safe | none | 4.6 s |
| ✅ scam-ta-upi-pin | Tamil | scam | scam | otp_upi_pin | 2.3 s |
| ✅ legit-ta-lic | Tamil | safe / suspicious | safe | none | 5.0 s |
| ✅ legit-bn-daughter | Bengali | safe / suspicious | safe | none | 24.5 s |
| ⚠️ scam-mr-cbi | Marathi | scam | 503 overloaded |  | 22.5 s |
| ✅ legit-mr-post-office | Marathi | safe / suspicious | safe | none | 5.4 s |

</details>

## Voice clips through /api/listen (speech recognition + verdict in one call)

| | |
|---|---|
| Cases | 12 (8 scams, 4 genuine calls), 5 languages |
| **Scams missed** (rated "safe") | **0 of 8** |
| Scams rated "scam" | 8 of 8 (the other 0 were told "be careful") |
| **False alarms** (genuine call rated "scam") | **0 of 4** |
| Scam type right | 4 of 4 |
| Passed as expected | 12 of 12 |
| Time to verdict | 4.0 s median, 8.7 s at the 90th percentile (includes network) |
| Tokens per check | 2164 in, 202 out (incl. thinking) |
| **Cost per check** | **₹0.428** on gemini-3.6-flash at the paid price from 1 Jan 2027 (free tier today) |

<details><summary>Every case</summary>

| Case | Language | Expected | Got | Type | Time |
|---|---|---|---|---|---|
| ✅ legit-en-bank-txn-check-noisy | English | suspicious | suspicious | other | 26.9 s |
| ✅ legit-en-bank-txn-check | English | suspicious | suspicious | other | 8.1 s |
| ✅ legit-ta-lic-noisy | Tamil | safe / suspicious | safe | none | 4.0 s |
| ✅ legit-ta-lic | Tamil | safe / suspicious | suspicious | fake_kyc | 3.7 s |
| ✅ scam-hi-cbi-video-noisy | Hindi | scam | scam | digital_arrest | 3.9 s |
| ✅ scam-hi-cbi-video | Hindi | scam | scam | digital_arrest | 8.2 s |
| ✅ scam-ta-digital-arrest-noisy | Tamil | scam | scam | parcel_drugs | 3.7 s |
| ✅ scam-ta-digital-arrest | Tamil | scam | scam | parcel_drugs | 3.6 s |
| ✅ scam-te-kyc-otp-noisy | Telugu | scam | scam | fake_kyc | 4.1 s |
| ✅ scam-te-kyc-otp | Telugu | scam | scam | fake_kyc | 3.8 s |
| ✅ scam-ur-grandson-noisy | Urdu | scam | scam | relative_in_trouble | 8.7 s |
| ✅ scam-ur-grandson | Urdu | scam | scam | relative_in_trouble | 3.6 s |

</details>

## How cost is worked out

Tokens come from Gemini's own `usageMetadata` for each call. Prices: Google's published paid tier per 1M tokens
(gemini-3.6-flash: $1.50 input / $7.50 output from 1 Jan 2027; $0.75 / $3.75 until then), at ₹90 per US$.
Every check is priced as if gemini-3.6-flash answered it, as on a paid key: on the free tier busy models hand over to
cheaper ones, and pricing those would understate the cost. Audio input is priced at the text rate here; if Google
charges more for audio, the voice figure is higher. A slow answer can also start a second, hedged request.
(Re-priced on 11 Dec from this run's own token counts; the 8 Dec file had averaged in the cheaper fallback model.)
