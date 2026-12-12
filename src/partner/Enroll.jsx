// Enroll families: one link / QR code for the partner. A family opens it, sets up
// Second Voice for their parent, and chooses whether to share safety status.
import { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { partnerApi } from '../lib/partnerApi.js';
import { Icon } from '../family/ui.jsx';
import { Loaded, useLoad } from './common.jsx';

export default function Enroll({ org }) {
  const [version, setVersion] = useState(0);
  const fn = useCallback(() => (version ? partnerApi.newEnroll() : partnerApi.enroll()), [version]);
  const state = useLoad(fn);
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState(false);
  const url = state.data ? `${window.location.origin}${state.data.path}` : '';

  useEffect(() => {
    if (!url) return;
    QRCode.toDataURL(url, { width: 520, margin: 1, color: { dark: '#14213d', light: '#ffffff' } }).then(setQr, () => setQr(''));
  }, [url]);

  const message = `${org?.name ? `${org.name} now offers` : 'We now offer'} Second Voice, free: your parent can ask out loud "is this call a scam?" in their own language, and you get an alert if something is wrong. Set it up in 2 minutes: ${url}`;

  return (
    <>
      <header className="p-head">
        <div>
          <h1>Enroll families</h1>
          <p className="muted">Share one link. Each family sets up their parent in about two minutes.</p>
        </div>
      </header>
      <Loaded state={state}>
        {(e) => (
          <div className="p-grid">
            <section className="card-f qr-box">
              {qr ? <img src={qr} alt="QR code to enroll a family" /> : <div className="spin" style={{ margin: '40px auto' }} />}
              <p className="pair-code">{e.code}</p>
              <p className="muted small" style={{ wordBreak: 'break-all' }}>
                {url}
              </p>
              <div className="btn-row">
                <button
                  type="button"
                  className="btn primary"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(message);
                      setCopied(true);
                    } catch {
                      setCopied(false);
                    }
                  }}
                >
                  <Icon name="copy" size={18} /> {copied ? 'Copied' : 'Copy invitation'}
                </button>
                <a className="btn ghost" href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer">
                  <Icon name="share" size={18} /> Share on WhatsApp
                </a>
              </div>
              <p className="muted small">
                Valid until {new Date(e.expiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}.{' '}
                <button
                  type="button"
                  className="p-link"
                  onClick={() => {
                    if (window.confirm('Make a new link? The current link and QR code will stop working.')) setVersion((v) => v + 1);
                  }}
                >
                  Make a new link
                </button>
              </p>
            </section>
            <section className="card-f">
              <h2>How it works</h2>
              <ol className="p-steps">
                <li>
                  <b>Share the link</b> in branch, by SMS, WhatsApp or on a poster with the QR code.
                </li>
                <li>
                  <b>The son or daughter sets it up</b> on their phone, then connects their parent’s phone by scanning a code.
                </li>
                <li>
                  <b>The family chooses</b> whether {org?.name || 'you'} may see their parent’s safety status (check-in, needs
                  help). It is on by default and they can turn it off any time.
                </li>
              </ol>
              <h2>What you will see</h2>
              <ul className="p-steps">
                <li>Counts: calls checked, scams caught, families alerted, check-ins.</li>
                <li>The type and language of each flagged call, never the words.</li>
                <li>For families who share: today’s check-in status and open alerts.</li>
              </ul>
              <p className="muted small">Never: what was said, family names or numbers, or check-in notes.</p>
            </section>
          </div>
        )}
      </Loaded>
    </>
  );
}
