// The scams Second Voice knows by name. The AI must answer with one of SCAM_TYPES
// (the family app, the partner console and the Scam Number Network group by them).

export const SCAM_TYPES = [
  'digital_arrest',
  'fake_authority',
  'parcel_drugs',
  'fake_kyc',
  'electricity_disconnection',
  'otp_upi_pin',
  'remote_access_app',
  'lottery_prize',
  'refund_cashback',
  'relative_in_trouble',
  'investment_or_job',
  'other',
  'none',
];

// The scams the stories rotate through, least-told first, so over a week of
// listening the elder hears every common trick once.
export const STORY_THEMES = [
  {
    id: 'digital_arrest',
    seed: 'A caller says he is from the police or CBI, that a case is registered in her name, keeps her on a video call for hours, says she is under "digital arrest", must not tell anyone, and must move her savings to a "verification account".',
  },
  {
    id: 'parcel_drugs',
    seed: 'A courier company calls about a parcel in his name with drugs or fake passports inside, then "transfers" the call to a police officer who demands money to settle it.',
  },
  {
    id: 'fake_kyc',
    seed: 'A "bank" caller says the KYC is pending and the account will be blocked today, and asks for the OTP that just came on the phone to "update" it.',
  },
  {
    id: 'electricity_disconnection',
    seed: 'A message and then a call say the electricity will be cut tonight because the last bill was not updated, and to call an "officer" who asks to install an app or pay a small amount by UPI.',
  },
  {
    id: 'relative_in_trouble',
    seed: 'A crying voice says it is the grandson, he has had an accident or been arrested, needs money right now, and please do not tell his parents.',
  },
  {
    id: 'remote_access_app',
    seed: 'A helpful caller offers to fix a problem with the pension or bank app and asks him to install AnyDesk or a "support" app and read out the number on the screen.',
  },
  {
    id: 'lottery_prize',
    seed: 'A cheerful caller says she has won a car or a big prize in a lucky draw, and only needs to pay a small tax or processing fee first.',
  },
  {
    id: 'refund_cashback',
    seed: 'A caller offers a refund or cashback and sends a UPI "collect" request, saying to enter the PIN to receive the money, when the PIN actually sends money.',
  },
  {
    id: 'investment_or_job',
    seed: 'A friendly person on WhatsApp shares a scheme that doubles money, shows small early profits to build trust, then asks for a big deposit.',
  },
  {
    id: 'fake_authority',
    seed: 'A caller claiming to be from TRAI or the telecom company says the SIM will be blocked in two hours because the Aadhaar was misused, and connects to a "senior officer".',
  },
];
