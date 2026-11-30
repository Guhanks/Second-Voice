// Offline safety net: a local keyword check used when the network or the
// LLM is unavailable, and as a floor under the LLM's verdict.

const STRONG = [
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

const MEDIUM = [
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
