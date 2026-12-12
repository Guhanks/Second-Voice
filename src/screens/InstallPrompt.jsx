// Shown on the elder's phone right after it is paired, while the family member is
// still holding it: put Second Voice on the home screen, so the elder opens it with
// one tap on the icon (full screen, no browser bar), never by typing an address.
// Written in English: the person setting it up reads it, not the elder.
import { useEffect, useState } from 'react';
import { canPromptInstall, isInstalled, isIos, onInstallChange, promptInstall } from '../lib/pwa.js';

export default function InstallPrompt({ elderName }) {
  const [, redraw] = useState(0);
  const [result, setResult] = useState(null);
  useEffect(() => onInstallChange(() => redraw((n) => n + 1)), []);

  if (isInstalled() || result === 'accepted') return <p className="install-note ok">✓ Second Voice is on {elderName || 'their'} home screen.</p>;
  const who = elderName ? `${elderName}’s` : 'the';

  if (canPromptInstall())
    return (
      <div className="install-box">
        <button type="button" className="install-btn" onClick={async () => setResult(await promptInstall())}>
          📲 Put Second Voice on {who} home screen
        </button>
        <p className="install-note">One tap on the icon opens it, full screen. {result === 'dismissed' ? 'You can add it later from the browser menu.' : ''}</p>
      </div>
    );

  return (
    <div className="install-box">
      <p className="install-steps">
        📲 Put Second Voice on {who} home screen:{' '}
        {isIos() ? (
          <>
            tap <b>Share</b> (the square with an arrow), then <b>Add to Home Screen</b>.
          </>
        ) : (
          <>
            open the browser menu <b>⋮</b>, then <b>Add to Home screen</b> (or <b>Install app</b>).
          </>
        )}
      </p>
    </div>
  );
}
