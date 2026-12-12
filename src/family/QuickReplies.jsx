// Messages to the elder, shown here in their language with an English gloss,
// and spoken aloud on their phone the moment they arrive. Tap a ready message,
// type your own, or tap the mic and say it.
import { useState } from 'react';
import { t } from '../lib/i18n.js';
import { familyApi } from '../lib/familyApi.js';
import { Icon } from './ui.jsx';
import VoiceInput from './VoiceInput.jsx';

const KEYS = ['qrCalling', 'qrDontPay', 'qrNoOtp', 'qrComing', 'qrProud'];

export default function QuickReplies({ lang, alertId = null, elderName, onSent }) {
  const [custom, setCustom] = useState('');
  const [sending, setSending] = useState(null);
  const [result, setResult] = useState('');

  async function send(text, key) {
    setSending(key);
    setResult('');
    try {
      const r = await familyApi.reply(alertId, text);
      setResult(r.deliveredLive ? `✓ ${elderName} is hearing it now.` : `✓ Sent. ${elderName} will hear it when Second Voice is next open.`);
      setCustom('');
      onSent?.();
    } catch {
      setResult('Could not send. Check the connection.');
    } finally {
      setSending(null);
    }
  }

  return (
    <div>
      <div className="chips">
        {KEYS.map((k) => (
          <button key={k} type="button" className="chip" disabled={!!sending} onClick={() => send(t(lang, k), k)}>
            {sending === k ? 'Sending…' : t(lang, k)}
            {lang !== 'en' && <span className="gloss">{t('en', k)}</span>}
          </button>
        ))}
      </div>
      <form
        className="row"
        style={{ marginTop: 10 }}
        onSubmit={(e) => {
          e.preventDefault();
          if (custom.trim()) send(custom.trim(), 'custom');
        }}
      >
        <label className="field grow" style={{ margin: 0 }}>
          <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Type, or tap the mic and speak…" maxLength={200} aria-label="Your message" />
        </label>
        <VoiceInput lang={lang} disabled={!!sending} onText={(text) => setCustom(text.slice(0, 200))} />
        <button type="submit" className="icon-btn" disabled={!custom.trim() || !!sending} aria-label="Send">
          <Icon name="send" />
        </button>
      </form>
      <p className="muted small" style={{ margin: '6px 2px 0' }}>
        Speaking? Use the language {elderName} understands; check the words, then send.
      </p>
      {result && <p className="small" style={{ marginBottom: 0 }}>{result}</p>}
    </div>
  );
}
