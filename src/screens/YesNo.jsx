import { t } from '../lib/i18n.js';
import { CheckIcon, CrossIcon } from './icons.jsx';

// Two huge answer buttons, shown whenever the app asks a yes/no question.
// They work alongside the spoken answer, and on their own when there is no mic.
// tapOnly: Call Guard, where the caller may still be on speaker: only a tap counts.
export default function YesNo({ lang, onAnswer, tapOnly = false }) {
  return (
    <div className="yesno">
      <p className="hint">{t(lang, tapOnly ? 'tapYesNo' : 'sayYesNo')}</p>
      <div className="yesno-row">
        <button type="button" className="answer yes" onClick={() => onAnswer('yes')}>
          <CheckIcon className="answer-icon" />
          {t(lang, 'yes')}
        </button>
        <button type="button" className="answer no" onClick={() => onAnswer('no')}>
          <CrossIcon className="answer-icon" />
          {t(lang, 'no')}
        </button>
      </div>
    </div>
  );
}
