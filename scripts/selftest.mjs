// npm test: checks that need no keys and no browser.
// Language detection, spoken yes/no, the offline keyword check, the alert text,
// and the two server handlers' no-key behaviour.
import { readFileSync } from 'node:fs';
import { detectLanguage } from '../src/lib/languages.js';
import { parseYesNo } from '../src/lib/yesno.js';
import { keywordCheck } from '../src/lib/keywords.js';
import { buildAlertText } from '../src/lib/alertText.js';
import { t } from '../src/lib/i18n.js';
import { analyze, applyAuthorityFloor } from '../server/analyze.js';
import { alert } from '../server/alert.js';
import { tts } from '../server/tts.js';

let passed = 0;
let failed = 0;
function check(name, got, want) {
  if (got === want) passed++;
  else {
    failed++;
    console.log(`FAIL  ${name}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
  }
}

const cases = JSON.parse(readFileSync(new URL('../eval/cases.json', import.meta.url), 'utf8'));

// Language detection
for (const c of cases) check(`detect ${c.id}`, detectLanguage(c.transcript, 'en'), c.lang);
check('latin text keeps the locked language', detectLanguage('police called about parcel', 'ta'), 'ta');
check('urdu', detectLanguage('کیا فون کرنے والے نے پیسے مانگے', 'hi'), 'ur');
check('assamese', detectLanguage('ফোন কৰা মানুহজনে টকা বিচাৰিছিল', 'bn'), 'as');
check('punjabi', detectLanguage('ਪੁਲਿਸ ਨੇ ਫ਼ੋਨ ਕੀਤਾ', 'en'), 'pa');

// Spoken yes / no
for (const [said, want] of [
  ['yes', 'yes'], ['ஆமா', 'yes'], ['இல்லை', 'no'], ["don't tell her", 'no'], ['हाँ जी', 'yes'], ['नहीं', 'no'],
  ['হয়', 'yes'], ['নহয়', 'no'], ['ok sari', 'yes'], ['ہاں', 'yes'], ['ਹਾਂਜੀ', 'yes'], ['ନା', 'no'], ['hmm what', null],
  // consent safety: ordinary speech that merely contains a yes word is NOT a yes
  ['क्या हो गया?', null], ['जी?', null], ['okay wait', 'no'], ['बताओ मत', 'no'], ['tell her', 'yes'],
  ['हो', 'yes'], ['हाँ जी बता दीजिए', 'yes'], ['ஓகே', 'yes'], ['नो', 'no'],
]) check(`yes/no "${said}"`, parseYesNo(said), want);

// Offline keyword check: every scam >= 3, every legitimate call < 3
for (const c of cases) {
  const { score } = keywordCheck(c.transcript);
  check(`offline check ${c.id}`, c.id.startsWith('scam') ? score >= 3 : score < 3, true);
}

// Strings and alert text
check('name in spoken question', t('ta', 'askTell', { name: 'Priya' }), 'Priya-கிட்ட சொல்லட்டுமா?');
check('unknown language falls back to English', t('xx', 'greet'), t('en', 'greet'));
check('alert ends with call to action', buildAlertText({ risk: 'scam' }).endsWith('Please call them now.'), true);

// A claimed bank / police caller is never "safe"; an ordinary call stays safe
const safe = { risk: 'safe', reason: 'r', spoken_reply: 'x', reply_language: 'ta' };
check('bank caller raised to suspicious', applyAuthorityFloor(safe, 'Someone from my bank called').risk, 'suspicious');
check('tamil police caller raised', applyAuthorityFloor(safe, 'போலீஸ் phone பண்ணாங்க').risk, 'suspicious');
check('raised reply is in their language', applyAuthorityFloor(safe, 'bank called').spoken_reply, t('ta', 'fbSuspicious'));
check('clinic call stays safe', applyAuthorityFloor(safe, 'clinic called about my appointment').risk, 'safe');

// Server handlers without keys must answer, never crash
const saved = { ...process.env };
delete process.env.GEMINI_API_KEY;
delete process.env.TELEGRAM_BOT_TOKEN;
delete process.env.TELEGRAM_CHAT_ID;
check('analyze without key', (await analyze({ transcript: 'police asked OTP', lang: 'en' })).body.error, 'not_configured');
check('analyze empty input', (await analyze({})).status, 400);
check('alert without token', (await alert({ risk: 'scam' })).body.error, 'not_configured');
check('tts without key', (await tts({ text: 'hello', lang: 'en' })).body.error, 'not_configured');
check('tts empty text', (await tts({})).status, 400);
Object.assign(process.env, saved);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
