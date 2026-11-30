// Spoken yes/no across all supported languages. All lists are checked on every
// answer because elders code-switch ("haan", "ok", "illai") freely.
//
// This decides whether a family alert is sent, so it is deliberately strict:
//  - any "no" word anywhere wins ("don't tell her", "बताओ मत")
//  - "yes" only counts when the answer STARTS with a yes word, so ordinary
//    speech that merely contains one ("क्या हो गया?" = "what happened?") is not consent
//  - fillers that also mean "pardon?" or "hmm" (जी, ji, உம், হুম) are not yes

const YES = [
  'yes', 'yeah', 'yep', 'ok', 'okay', 'sure', 'tell', 'haan', 'han', 'haa', 'aama', 'amam', 'sari', 'avunu', 'houdu', 'athe',
  'एस', 'येस', 'ओके', 'யெஸ்', 'ஓகே', 'ఓకే', 'ಓಕೆ', 'ഓക്കേ',
  'हाँ', 'हां', 'हाँजी', 'हांजी', 'ठीक', 'बता', 'बताइए', 'बताओ', 'होय', 'हो', 'सांगा',
  'ஆமா', 'ஆமாம்', 'ஆம்', 'சரி', 'சொல்லுங்க', 'சொல்லு',
  'అవును', 'సరే', 'ఔను', 'చెప్పండి', 'చెప్పు',
  'ಹೌದು', 'ಸರಿ', 'ಹೇಳಿ',
  'അതെ', 'ശരി', 'പറയൂ',
  'হ্যাঁ', 'হাঁ', 'ঠিক', 'বলুন', 'হয়', 'হয়', 'কওক',
  'હા', 'હાં', 'બરાબર', 'કહો',
  'ਹਾਂ', 'ਹਾਂਜੀ', 'ਠੀਕ', 'ਦੱਸੋ',
  'ହଁ', 'ଠିକ', 'ହଉ', 'କୁହନ୍ତୁ',
  'ہاں', 'ٹھیک', 'بتائیں', 'بتا',
];

const NO = [
  'no', 'nope', 'not', 'dont', "don't", 'wait', 'nahi', 'nahin', 'nai', 'na', 'mat', 'illai', 'illa', 'ledu', 'venda', 'vendam',
  'नो', 'நோ',
  'नहीं', 'नही', 'ना', 'मत', 'नाही', 'नको', 'रुको',
  'இல்லை', 'இல்ல', 'வேண்டாம்', 'வேணாம்',
  'లేదు', 'కాదు', 'వద్దు',
  'ಇಲ್ಲ', 'ಬೇಡ', 'ಅಲ್ಲ',
  'ഇല്ല', 'വേണ്ട', 'അല്ല',
  'না', 'নয়', 'নহয়', 'নহয়', 'নাই', 'নালাগে',
  'ના', 'નહીં', 'નથી',
  'ਨਹੀਂ', 'ਨਾ', 'ਨਾਂਹ',
  'ନା', 'ନାହିଁ', 'ନାଇଁ',
  'نہیں', 'نا', 'مت',
];

const norm = (s) => s.normalize('NFC').toLowerCase();
const YES_SET = new Set(YES.map(norm));
const NO_SET = new Set(NO.map(norm));

/** @returns {'yes' | 'no' | null} */
export function parseYesNo(text) {
  if (!text) return null;
  const tokens = norm(text)
    .split(/[\s,.!?।॥؟،"“”‘’()-]+/u)
    .filter(Boolean);
  if (!tokens.length) return null;
  if (tokens.some((w) => NO_SET.has(w))) return 'no';
  if (YES_SET.has(tokens[0])) return 'yes';
  return null;
}
