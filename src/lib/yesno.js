// Spoken yes/no across all supported languages. All lists are checked on every
// answer because elders code-switch ("haan", "ok", "illai") freely.
//
// This decides whether a family alert is sent, so it is deliberately strict:
//  - a "no" word wins ("don't tell her", "बताओ मत"); an answer that starts with yes
//    but also says no is unclear and asked again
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

// A closing "na" after a request softens it ("बता दो ना" = "do tell her", "सांगा ना",
// "haan bata do na"): Hindi, Marathi, Punjabi, Urdu and Hinglish. Not in Bengali,
// Assamese or Odia, where a final "না/ନା" after a verb means "don't".
const SOFT_NA = ['na', 'naa', 'ना', 'ਨਾ', 'نا'];
// Polite openers that are not an answer by themselves: "जी हाँ" = "yes (respectfully)".
const OPENERS = ['जी', 'ji', 'jee', 'ਜੀ', 'جی'];

// Yes-words that are the verb "tell": a no-word after one negates it ("बताओ मत" =
// "don't tell"), unlike after "हाँ"/"okay", where yes-then-no is unclear.
const TELL = [
  'tell', 'बता', 'बताइए', 'बताओ', 'सांगा', 'சொல்லுங்க', 'சொல்லு', 'చెప్పండి', 'చెప్పు', 'ಹೇಳಿ', 'പറയൂ',
  'বলুন', 'কওক', 'કહો', 'ਦੱਸੋ', 'କୁହନ୍ତୁ', 'بتائیں', 'بتا',
];

const norm = (s) => s.normalize('NFC').toLowerCase();
const TELL_SET = new Set(TELL.map(norm));
const YES_SET = new Set(YES.map(norm));
const NO_SET = new Set(NO.map(norm));
const SOFT_SET = new Set(SOFT_NA.map(norm));
const OPENER_SET = new Set(OPENERS.map(norm));

/**
 * @returns {'yes' | 'no' | null}  null = not clear: the question is asked again.
 * A no-word wins, except that an answer starting with yes and also containing a
 * no-word is unclear ("haan... nahi, mat batao"), not a silent "no".
 */
export function parseYesNo(text) {
  if (!text) return null;
  let tokens = norm(text)
    .split(/[\s,.!?।॥؟،"“”‘’()-]+/u)
    .filter(Boolean);
  if (tokens.length > 1 && OPENER_SET.has(tokens[0])) tokens = tokens.slice(1);
  if (!tokens.length) return null;
  const startsYes = YES_SET.has(tokens[0]);
  const noWords = tokens.filter((w) => NO_SET.has(w));
  if (!noWords.length) return startsYes ? 'yes' : null;
  if (!startsYes) return 'no';
  // Starts with yes and ends with a softening "na" (its only no-word): still yes.
  if (noWords.length === 1 && SOFT_SET.has(noWords[0]) && tokens[tokens.length - 1] === noWords[0]) return 'yes';
  if (TELL_SET.has(tokens[0])) return 'no'; // "बताओ मत", "tell... don't": the verb, negated
  return null; // "हाँ... नहीं", "okay wait": unclear, ask again
}
