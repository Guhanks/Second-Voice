// Turn on free phone notifications for this family member.
import { useState } from 'react';
import { enablePush, familyApi, isIos, isStandalone, pushSupported } from '../lib/familyApi.js';
import { Icon } from './ui.jsx';

export default function PushSetup({ on = false, compact = false }) {
  const [status, setStatus] = useState(on ? 'on' : 'idle');
  const [testMsg, setTestMsg] = useState('');
  const iosNeedsInstall = isIos() && !isStandalone();

  async function enable() {
    setStatus('working');
    setStatus(await enablePush());
  }
  async function test() {
    setTestMsg('Sending…');
    try {
      const r = await familyApi.testPush();
      setTestMsg(r.sent > 0 ? 'Sent. Your phone should show it now.' : 'No phone is subscribed yet. Turn alerts on first.');
    } catch {
      setTestMsg('Could not send the test.');
    }
  }

  return (
    <div className={compact ? '' : 'card-f'}>
      {!compact && (
        <div className="row" style={{ marginBottom: 10 }}>
          <Icon name="bell" size={28} />
          <div className="grow">
            <b>Alerts come as a normal phone notification.</b>
            <div className="muted small">Free. No Telegram, WhatsApp or SMS needed.</div>
          </div>
        </div>
      )}
      {iosNeedsInstall ? (
        <p className="note">
          On iPhone: tap <b>Share</b> → <b>Add to Home Screen</b>, open Second Voice Family from there, then turn alerts on.
          (Apple allows web notifications only for Home Screen apps, iOS 16.4 or later.)
        </p>
      ) : !pushSupported() ? (
        <p className="note">This browser can’t show notifications. Use Chrome on Android, or Safari on iPhone from the Home Screen.</p>
      ) : status === 'on' ? (
        <div className="stack">
          <p className="ok-msg">✓ Alerts are on for this phone.</p>
          <button type="button" className="btn ghost block" onClick={test}>
            Send me a test alert
          </button>
          {testMsg && <p className="muted small">{testMsg}</p>}
        </div>
      ) : (
        <div className="stack">
          <button type="button" className="btn amber block" onClick={enable} disabled={status === 'working'}>
            {status === 'working' ? 'Asking…' : 'Turn on alerts'}
          </button>
          {status === 'denied' && (
            <p className="error-msg">Notifications are blocked. Allow them in the browser’s site settings, then try again.</p>
          )}
          {status === 'error' && <p className="error-msg">Could not turn alerts on. Check the connection and try again.</p>}
          {status === 'unsupported' && <p className="error-msg">This browser doesn’t support notifications.</p>}
        </div>
      )}
    </div>
  );
}
