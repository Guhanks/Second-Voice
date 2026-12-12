// Guardrails: the safety rules in code that sit around the AI.
// They can only ever make a verdict MORE careful (raise "safe" to "suspicious"),
// never less. Shared by the server and the elder's phone (no Node-only code here).
//
// Change a word list or a threshold here; the server and the app both pick it up.

// ---- 1. Official authority: a caller claiming to be a bank, police or government
// can never be verified by phone, so such a call is never "safe". (server/analyze.js)
export const AUTHORITY =
  /\b(bank|police|cbi|customs|court|rbi|trai|government|income tax|ed officer)\b|बैंक|बँक|पुलिस|पोलीस|सरकार|போலீஸ்|பேங்க்|வங்கி|పోలీస్|బ్యాంక్|ಪೊಲೀಸ್|ಬ್ಯಾಂಕ್|പോലീസ്|ബാങ്ക്|পুলিশ|পুলিচ|ব্যাংক|বেংক|પોલીસ|બેંક|ਪੁਲਿਸ|ਬੈਂਕ|ପୋଲିସ|ବ୍ୟାଙ୍କ|پولیس|بینک/i;

// ---- 2. Scam Number Network: a number reported by this many families is
// "confirmed", and a call from it is never "safe". Fewer reports are a warning only.
export const NUMBER_CONFIRMED_AT = 3;

// ---- 3. Keyword floor (on the phone, also offline): high-risk words in what the
// elder said. STRONG words score 2, MEDIUM words 1; at KEYWORD_FLOOR_SCORE or more,
// a "safe" verdict is raised to "suspicious".
export const KEYWORD_FLOOR_SCORE = 3;

export const STRONG = [
  // credentials, remote access, arrest, secrecy
  'otp', 'pin', 'upi pin', 'cvv', 'anydesk', 'any desk', 'teamviewer', 'team viewer', 'quicksupport', 'screen share',
  'digital arrest', 'arrest', 'warrant', 'cbi', 'enforcement directorate', 'customs', 'narcotics', 'money laundering',
  "don't tell", 'do not tell', 'dont tell', 'not tell anyone', 'keep it secret', "don't hang up", 'do not hang up',
  'verification account', 'safe account', 'rbi account',
  'ओटीपी', 'गिरफ्तार', 'गिरफ़्तार', 'मत बताना', 'किसी को मत', 'अटक', 'कोणालाही सांगू नका',
  'ஓடிபி', 'கைது', 'சொல்லக்கூடாது', 'யார்கிட்டயும்',
  'అరెస్ట్', 'ఎవరికీ చెప్పవద్దు',
  'ಬಂಧನ', 'ಅರೆಸ್ಟ್', 'ಯಾರಿಗೂ ಹೇಳಬೇಡಿ',
  'അറസ്റ്റ്', 'ആരോടും പറയരുത്',
  'গ্রেপ্তার', 'গ্রেফতার', 'কাউকে বলবেন না', 'বলতে মানা', 'কাউকে বলো না',
  'ધરપકડ', 'કોઈને કહેતા નહીં',
  'ਗ੍ਰਿਫ਼ਤਾਰ', 'ਗ੍ਰਿਫਤਾਰ',
  'ଗିରଫ',
  'গ্ৰেপ্তাৰ',
  'گرفتار', 'کسی کو مت',
];

export const MEDIUM = [
  'police', 'polis', 'transfer', 'parcel', 'courier', 'drugs', 'kyc', 'lottery', 'prize', 'refund', 'cashback',
  'electricity', 'bijli', 'disconnect', 'account block', 'blocked', 'money', 'paisa', 'paise', 'panam', 'court',
  'accident', 'urgent', 'immediately', 'turant', 'udane',
  'पुलिस', 'पोलीस', 'पैसे', 'पैसा', 'पार्सल', 'बिजली', 'कूरियर', 'तुरंत', 'वीज', 'कापणार', 'लगेच',
  'போலீஸ்', 'பணம்', 'பார்சல்', 'கரண்ட்', 'உடனே',
  'এখনই', 'অ্যাক্সিডেন্ট',
  'పోలీస్', 'డబ్బు', 'పార్సెల్', 'కరెంట్',
  'ಪೊಲೀಸ್', 'ಹಣ', 'ಪಾರ್ಸೆಲ್',
  'പോലീസ്', 'പണം', 'പാഴ്സൽ',
  'পুলিশ', 'টাকা', 'পার্সেল',
  'પોલીસ', 'પૈસા', 'પાર્સલ',
  'ਪੁਲਿਸ', 'ਪੈਸੇ', 'ਪਾਰਸਲ',
  'ପୋଲିସ', 'ଟଙ୍କା',
  'পুলিচ', 'টকা',
  'پولیس', 'پیسے', 'پارسل',
];

const isLatin = (s) => /^[\x20-\x7e]+$/.test(s);
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function matches(text, term) {
  if (isLatin(term)) return new RegExp(`\\b${escape(term)}\\b`, 'i').test(text);
  return text.includes(term.normalize('NFC'));
}

export function keywordCheck(transcript) {
  const text = (transcript || '').normalize('NFC').toLowerCase();
  const hits = [];
  let score = 0;
  for (const term of STRONG) if (matches(text, term)) { hits.push(term); score += 2; }
  for (const term of MEDIUM) if (matches(text, term)) { hits.push(term); score += 1; }
  return { score, hits };
}

// ---- 4. Gemini's own content filters. Victims describe threats, drugs and arrests;
// don't let default filters block the very descriptions we need to judge. Only
// clearly high-harm output is blocked.
export const SAFETY = [
  'HARM_CATEGORY_HARASSMENT',
  'HARM_CATEGORY_HATE_SPEECH',
  'HARM_CATEGORY_SEXUALLY_EXPLICIT',
  'HARM_CATEGORY_DANGEROUS_CONTENT',
].map((category) => ({ category, threshold: 'BLOCK_ONLY_HIGH' }));
