// One pipeline, language is a variable. Shared by the browser and the server.

export const LANGS = {
  en: { bcp47: 'en-IN', name: 'English', native: 'English' },
  hi: { bcp47: 'hi-IN', name: 'Hindi', native: 'हिन्दी' },
  ta: { bcp47: 'ta-IN', name: 'Tamil', native: 'தமிழ்' },
  te: { bcp47: 'te-IN', name: 'Telugu', native: 'తెలుగు' },
  kn: { bcp47: 'kn-IN', name: 'Kannada', native: 'ಕನ್ನಡ' },
  ml: { bcp47: 'ml-IN', name: 'Malayalam', native: 'മലയാളം' },
  bn: { bcp47: 'bn-IN', name: 'Bengali', native: 'বাংলা' },
  mr: { bcp47: 'mr-IN', name: 'Marathi', native: 'मराठी' },
  gu: { bcp47: 'gu-IN', name: 'Gujarati', native: 'ગુજરાતી' },
  pa: { bcp47: 'pa-IN', name: 'Punjabi', native: 'ਪੰਜਾਬੀ' },
  or: { bcp47: 'or-IN', name: 'Odia', native: 'ଓଡ଼ିଆ' },
  as: { bcp47: 'as-IN', name: 'Assamese', native: 'অসমীয়া' },
  ur: { bcp47: 'ur-IN', name: 'Urdu', native: 'اردو', rtl: true },
};

export const LANG_CODES = Object.keys(LANGS);

export const isLang = (code) => typeof code === 'string' && Object.hasOwn(LANGS, code);

// Unicode blocks -> script tag. Devanagari and Bengali-Assamese scripts are
// shared by two languages each and are split by marker words below.
const BLOCKS = [
  [0x0900, 0x097f, 'deva'],
  [0x0980, 0x09ff, 'beng'],
  [0x0a00, 0x0a7f, 'pa'],
  [0x0a80, 0x0aff, 'gu'],
  [0x0b00, 0x0b7f, 'or'],
  [0x0b80, 0x0bff, 'ta'],
  [0x0c00, 0x0c7f, 'te'],
  [0x0c80, 0x0cff, 'kn'],
  [0x0d00, 0x0d7f, 'ml'],
  [0x0600, 0x06ff, 'ur'],
  [0x0750, 0x077f, 'ur'],
  [0xfb50, 0xfdff, 'ur'],
  [0xfe70, 0xfeff, 'ur'],
];

const SCRIPT_OF = { hi: 'deva', mr: 'deva', bn: 'beng', as: 'beng' }; // the rest: the language code itself

/**
 * Share of the letters in `text` written in `lang`'s script (0..1). English counts
 * Latin letters. Used to catch a "Kannada" story that came back in English.
 */
export function scriptShare(text, lang) {
  const want = lang === 'en' ? 'latin' : SCRIPT_OF[lang] || lang;
  let mine = 0;
  let letters = 0;
  for (const ch of String(text || '')) {
    const cp = ch.codePointAt(0);
    let tag = null;
    if ((cp >= 0x41 && cp <= 0x5a) || (cp >= 0x61 && cp <= 0x7a)) tag = 'latin';
    else tag = BLOCKS.find(([lo, hi]) => cp >= lo && cp <= hi)?.[2] || null;
    if (!tag) continue;
    letters++;
    if (tag === want) mine++;
  }
  return letters ? mine / letters : 0;
}

const MARATHI = /(आहे|नाही|मला|माझ्या|माझे|माझा|तुम्ही|सांगितल|केलं|केले|झालं|झाले|आणि|पाहिजे|म्हणाल|काय)/g;
const HINDI = /(है|हैं|नहीं|मुझे|मेरे|मेरा|क्या|और|था|थी|रहा|कहा|बोला)/g;
// ৰ and ৱ exist only in Assamese; the words are common Assamese function words.
const ASSAMESE = /([ৰৱ]|আছে|নাই|মোক|মোৰ|কৈছে|কৈছিল|আপোনাৰ)/g;

const count = (text, re) => (text.match(re) || []).length;

/**
 * Detect the language of an utterance from its script.
 * Latin-only text keeps the current language (Indian speech is heavily
 * code-switched, and romanised output is not evidence of English).
 */
export function detectLanguage(text, current = 'en') {
  const tally = {};
  let latin = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if ((cp >= 0x41 && cp <= 0x5a) || (cp >= 0x61 && cp <= 0x7a)) {
      latin++;
      continue;
    }
    for (const [lo, hi, tag] of BLOCKS) {
      if (cp >= lo && cp <= hi) {
        tally[tag] = (tally[tag] || 0) + 1;
        break;
      }
    }
  }
  const [top, n] = Object.entries(tally).sort((a, b) => b[1] - a[1])[0] || [null, 0];
  if (!top || n < 3 || n < latin * 0.3) return isLang(current) ? current : 'en';

  if (top === 'deva') {
    const mr = count(text, MARATHI);
    const hi = count(text, HINDI);
    if (mr > hi) return 'mr';
    if (hi > mr) return 'hi';
    return current === 'mr' ? 'mr' : 'hi';
  }
  if (top === 'beng') {
    if (count(text, ASSAMESE) > 0) return 'as';
    return current === 'as' ? 'as' : 'bn';
  }
  return top;
}
