// The assistant's name, and how people wake it ("Hey Saathi", like "Hey Google")
// and end a recording ("Saathi over"). Browser-safe: the Family app's sign-up form
// listens for these words, and the server strips them from what was said.
//
// To rename the assistant: change `name` and list how a speech recogniser may write
// the new name down (it often splits or misspells an Indian word).

export const ASSISTANT = {
  name: 'Saathi', // "companion" in Hindi and several Indian languages
  wakeWords: [
    'saathi', 'sathi', 'saathy', 'sathy', 'saati', 'sarthi', 'saarthi', 'sa thi', 'saa thi', 'sathiya', 'second voice',
    'साथी', 'ਸਾਥੀ', 'সাথী', 'சாத்தி', 'సాథీ', 'ಸಾಥಿ', 'സാഥി', 'સાથી', 'ସାଥୀ', 'ساتھی',
  ],
  // Said straight after the name ("Saathi over", "Saathi bas"): stop recording.
  // "Done" in each of the 13 languages, as the recogniser may write it (Latin or own script).
  stopWords: [
    // English
    'over', 'done', 'stop', 'finished', 'thats all', 'that is all',
    // Hindi / Urdu / Punjabi
    'bas', 'ho gaya', 'ho gya', 'khatam', 'khatm', 'बस', 'हो गया', 'ख़त्म', 'खत्म', 'بس', 'ختم', 'ہو گیا', 'ਬਸ', 'ਹੋ ਗਿਆ',
    // Tamil
    'mudinjathu', 'mudinjuthu', 'mudinjidhu', 'podhum', 'pothum', 'முடிந்தது', 'முடிஞ்சது', 'போதும்',
    // Telugu
    'ayipoyindi', 'aipoyindi', 'chalu', 'అయిపోయింది', 'చాలు',
    // Kannada
    'aytu', 'aithu', 'saaku', 'ಆಯ್ತು', 'ಸಾಕು',
    // Malayalam
    'kazhinju', 'mathi', 'കഴിഞ്ഞു', 'മതി',
    // Bengali / Assamese
    'shesh', 'hoye geche', 'xekh', 'hol', 'শেষ', 'হয়ে গেছে', 'হ’ল',
    // Marathi
    'zala', 'jhala', 'pure', 'झालं', 'झाले', 'संपलं', 'पुरे',
    // Gujarati
    'thai gayu', 'puru', 'પૂરું', 'થઈ ગયું', 'બસ',
    // Odia
    'sesa', 'hela', 'ଶେଷ', 'ହେଲା',
  ],
};
