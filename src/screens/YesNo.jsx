import { t } from '../lib/i18n.js';

// Two huge answer buttons, shown whenever the app asks a yes/no question.
// They work alongside the spoken answer, and on their own when there is no mic.
export default function YesNo({ lang, onAnswer }) {
  return (
    <div className="yesno">
      <p className="hint">{t(lang, 'sayYesNo')}</p>
      <div className="yesno-row">
        <button type="button" className="answer yes" onClick={() => onAnswer('yes')}>
          {t(lang, 'yes')}
        </button>
        <button type="button" className="answer no" onClick={() => onAnswer('no')}>
          {t(lang, 'no')}
        </button>
      </div>
    </div>
  );
}
