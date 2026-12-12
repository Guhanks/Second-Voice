// npm run i18n-review -- ta   (or hi, te, kn, ml, bn, mr, gu, pa, or, as, ur)
// Prints every line the elder's phone shows or speaks, in English and in that
// language, numbered: paste it into WhatsApp for a native speaker to check.
// They reply with the numbers to change and the better wording.
// Translations were written for this prototype and have not been reviewed yet.
import { keys, t } from '../src/lib/i18n.js';
import { LANGS } from '../src/lib/languages.js';

const lang = process.argv[2];
if (!lang || !LANGS[lang] || lang === 'en') {
  console.log(`Usage: npm run i18n-review -- <${Object.keys(LANGS).filter((l) => l !== 'en').join('|')}>`);
  process.exit(1);
}
const name = LANGS[lang].name;
console.log(`Second Voice: please check the ${name} below. It is spoken to elderly people, often when they are frightened.`);
console.log(`Is each line correct, natural and easy to understand? Reply with the number and a better wording.`);
console.log(`Words in {curly brackets} are filled in by the app (a name, a button label): keep them as they are.\n`);
// Keep {name}-style placeholders visible instead of filling them in.
const keep = new Proxy({}, { get: (_, k) => `{${String(k)}}` });
let n = 0;
for (const key of keys()) {
  const en = t('en', key, keep);
  const local = t(lang, key, keep);
  if (!en.trim()) continue;
  n += 1;
  console.log(`${n}. ${en}\n   ${local === en ? '(not translated: same as English)' : local}\n`);
}
