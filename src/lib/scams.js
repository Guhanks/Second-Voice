// The scam guide: the calls that most often target elderly people in India.
// `say` is read aloud by the 🔊 button in the elder's language (English, Hindi
// or Tamil; other languages fall back to English). Have a native speaker review.

// canDial: false shows the number without a tel: link, so testing and demos never
// place a real call to the national helpline. Set to true for real use.
export const HELPLINE = { number: '1930', site: 'https://cybercrime.gov.in', canDial: false };

export const SCAMS = [
  {
    id: 'digital_arrest',
    icon: '🚔',
    title: '"Digital arrest"',
    hook: 'A video call from someone in police or CBI uniform says you are under arrest for money laundering and must stay on camera.',
    signs: ['Police in uniform on WhatsApp video', 'You may not hang up or tell family', 'Asks you to "verify" money by transferring it'],
    act: ['There is no such thing as a digital arrest in Indian law', 'Hang up and call family or 1930'],
    say: {
      en: 'Digital arrest is not real. Police never arrest anyone on a video call, and never ask for money to verify. Hang up and call your family.',
      hi: 'डिजिटल अरेस्ट जैसा कुछ नहीं होता। पुलिस कभी वीडियो कॉल पर गिरफ़्तार नहीं करती और पैसे नहीं माँगती। फ़ोन काट दीजिए और घरवालों को बताइए।',
      ta: 'டிஜிட்டல் அரெஸ்ட் என்று எதுவும் இல்லை. போலீஸ் வீடியோ காலில் கைது செய்யமாட்டார்கள், பணமும் கேட்கமாட்டார்கள். போனை வைத்துவிட்டு குடும்பத்தாரிடம் சொல்லுங்கள்.',
    },
  },
  {
    id: 'parcel_drugs',
    icon: '📦',
    title: 'Parcel with drugs',
    hook: 'A "courier company" says a parcel in your name has drugs or fake passports, then transfers you to "police".',
    signs: ['You never sent such a parcel', 'Call is passed to an "officer"', 'Fine or "security deposit" to clear your name'],
    act: ['Courier companies never connect you to police', 'Hang up; do not press any number'],
    say: {
      en: 'A parcel with drugs in your name is a common trick. Courier companies never connect you to the police. Hang up.',
      hi: 'आपके नाम के पार्सल में ड्रग्स होने की बात एक आम धोखा है। कूरियर कंपनी कभी पुलिस से बात नहीं कराती। फ़ोन काट दीजिए।',
      ta: 'உங்கள் பெயரில் போதைப்பொருள் பார்சல் என்பது ஒரு சாதாரண மோசடி. கூரியர் கம்பெனி ஒருபோதும் போலீஸிடம் இணைக்காது. போனை வைத்துவிடுங்கள்.',
    },
  },
  {
    id: 'fake_kyc',
    icon: '🏦',
    title: 'Bank KYC / account blocked',
    hook: 'Someone "from your bank" says your account or card will be blocked today unless you update KYC.',
    signs: ['Urgent deadline: "today", "in 2 hours"', 'Asks for OTP, PIN, CVV or card number', 'Sends a link or asks to install an app'],
    act: ['Banks never ask for OTP or PIN on a call', 'Call the number printed on your card'],
    say: {
      en: 'Your bank will never ask for your OTP, PIN or card number on a phone call. Hang up and call the number on your card.',
      hi: 'बैंक कभी फ़ोन पर OTP, PIN या कार्ड नंबर नहीं माँगता। फ़ोन काटिए और कार्ड पर लिखे नंबर पर बैंक को फ़ोन कीजिए।',
      ta: 'வங்கி ஒருபோதும் போனில் OTP, PIN அல்லது கார்டு நம்பர் கேட்காது. போனை வைத்துவிட்டு கார்டில் உள்ள நம்பருக்கு அழையுங்கள்.',
    },
  },
  {
    id: 'electricity_disconnection',
    icon: '💡',
    title: 'Electricity cut-off tonight',
    hook: 'An SMS or call says your power will be cut tonight because the last bill was not updated.',
    signs: ['Personal mobile number, not the board', '"Call this officer" or "pay ₹10 to update"', 'Asks to install an app'],
    act: ['Check the bill on the official app or office', 'Never pay through a link from an SMS'],
    say: {
      en: 'The electricity board does not cut power by phone call or SMS. Check your bill with the office. Do not pay through any link.',
      hi: 'बिजली विभाग फ़ोन या SMS से बिजली नहीं काटता। बिल दफ़्तर से जाँचिए। किसी लिंक से पैसे मत भेजिए।',
      ta: 'மின்வாரியம் போன் அல்லது SMS மூலம் மின்சாரத்தை துண்டிக்காது. அலுவலகத்தில் பில்லை சரிபாருங்கள். எந்த லிங்க் மூலமும் பணம் கட்டாதீர்கள்.',
    },
  },
  {
    id: 'otp_upi_pin',
    icon: '🔢',
    title: 'OTP and UPI PIN',
    hook: 'Someone wants to send you money, a refund or a prize, and asks you to share an OTP or enter your UPI PIN.',
    signs: ['"Enter your PIN to receive money"', 'Reads out a code and asks you to repeat it', 'Sends a "collect request"'],
    act: ['You never need a PIN to receive money', 'Never tell anyone an OTP'],
    say: {
      en: 'You never need your UPI PIN to receive money. Never tell anyone an OTP, not even someone from the bank.',
      hi: 'पैसे पाने के लिए कभी UPI PIN की ज़रूरत नहीं होती। किसी को भी OTP मत बताइए, बैंक वाले को भी नहीं।',
      ta: 'பணம் பெற UPI PIN தேவையே இல்லை. OTP-ஐ யாரிடமும் சொல்லாதீர்கள், வங்கியில் இருந்து பேசுபவரிடம் கூட.',
    },
  },
  {
    id: 'remote_access_app',
    icon: '📱',
    title: 'Install this app',
    hook: 'A "helpful officer" asks you to install AnyDesk, TeamViewer or a support app to fix a problem.',
    signs: ['App lets them see your screen', 'They "guide" you to open your bank app', 'Calls about refunds or KYC'],
    act: ['Never install an app someone asks for on a call', 'If installed: switch off data and call family'],
    say: {
      en: 'Never install an app because a caller asked you to. It lets them see your phone and your bank. Hang up.',
      hi: 'फ़ोन करने वाले के कहने पर कोई ऐप मत डालिए। उससे वे आपका फ़ोन और बैंक देख सकते हैं। फ़ोन काट दीजिए।',
      ta: 'போனில் பேசுபவர் சொன்னதற்காக எந்த ஆப்பையும் இன்ஸ்டால் செய்யாதீர்கள். அதன் மூலம் உங்கள் போனையும் வங்கியையும் பார்ப்பார்கள். போனை வைத்துவிடுங்கள்.',
    },
  },
  {
    id: 'relative_in_trouble',
    icon: '🆘',
    title: 'Relative in trouble',
    hook: 'A crying voice says "it\'s me", or a stranger says your grandson is in an accident or arrested and needs money now.',
    signs: ['Panic and hurry', 'Voice sounds a little different (can be AI)', '"Don\'t tell mum and dad"'],
    act: ['Hang up and call the relative on their own number', 'Agree a family code word'],
    say: {
      en: 'If someone says a relative is in trouble and needs money, hang up and call that relative on their own number first.',
      hi: 'अगर कोई कहे कि आपका रिश्तेदार मुसीबत में है और पैसे चाहिए, तो फ़ोन काटिए और पहले उसी रिश्तेदार के नंबर पर फ़ोन कीजिए।',
      ta: 'உங்கள் உறவினர் ஆபத்தில் இருக்கிறார், பணம் வேண்டும் என்று யாராவது சொன்னால், போனை வைத்துவிட்டு அந்த உறவினரின் சொந்த நம்பருக்கு முதலில் அழையுங்கள்.',
    },
  },
  {
    id: 'lottery_prize',
    icon: '🎁',
    title: 'Lottery, prize or refund',
    hook: 'You have won a car, a lottery or a tax refund, and just need to pay a small fee or tax first.',
    signs: ['A prize for a contest you never entered', 'Pay first to receive it', 'Gift cards or crypto'],
    act: ['Real prizes never ask you to pay', 'Ignore and block the number'],
    say: {
      en: 'If you must pay money to receive a prize, it is a scam. Real prizes never ask for a fee.',
      hi: 'अगर इनाम पाने के लिए पैसे देने पड़ें, तो वह धोखा है। असली इनाम में कभी पैसे नहीं माँगे जाते।',
      ta: 'பரிசு பெற பணம் கட்ட வேண்டும் என்றால் அது மோசடி. உண்மையான பரிசுக்கு ஒருபோதும் கட்டணம் கேட்கமாட்டார்கள்.',
    },
  },
];

/** The three rules that cover almost every scam call. */
export const GOLDEN_RULES = [
  { icon: '🔐', text: 'Never share an OTP, PIN or card number on a call.' },
  { icon: '⏸️', text: 'Hurry and secrecy are the scammer\'s tools. Hang up; you can always call back.' },
  { icon: '📞', text: 'Call back on a number you already know: the bank card, the family, 1930.' },
];
