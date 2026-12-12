// Scam guide: the common scripts in plain words, to read and to share with parents.
// Closed, each row already says what the scam is in one line, how dangerous it is,
// and can be shared straight away.

// tag: how it gets you. urgent = threats and fear; money = asks for payment; phone = a trick on the phone itself.
import { useState } from 'react';
import { Icon } from './ui.jsx';
import { familyApi } from '../lib/familyApi.js';
import { SCAMS as SPOKEN } from '../lib/scams.js';

// The warning the elder's phone speaks, in their language (written so far in English,
// Hindi and Tamil: src/lib/scams.js). Same ids as the scam types.
const spokenWarning = (id, lang) => SPOKEN.find((s) => s.id === id)?.say?.[lang] || null;

const SCAMS = [
  {
    id: 'digital_arrest',
    icon: 'stop',
    tag: 'urgent',
    line: 'Fake police or CBI on a video call, keeping you on the line',
    title: '“Digital arrest”',
    say: 'They claim to be CBI, ED, police or customs on a video call, say you are under arrest, keep you on the call for hours and demand money for a “verification account”.',
    tell: 'There is no such thing as a digital arrest. No agency arrests or investigates anyone over a video call or asks for money.',
    do: 'Hang up. Call family. Report on 1930 or cybercrime.gov.in.',
  },
  {
    id: 'parcel_drugs',
    icon: 'alert',
    tag: 'urgent',
    line: 'A “courier” passes you to fake police over a parcel',
    title: 'Parcel with drugs',
    say: 'A courier (FedEx, DHL, India Post) parcel in your name has drugs or fake passports; you are “transferred” to police who ask for money.',
    tell: 'Couriers don’t transfer calls to police, and police don’t settle cases by phone payment.',
    do: 'Hang up. Never press numbers they ask you to press.',
  },
  {
    id: 'fake_kyc',
    icon: 'alert',
    tag: 'phone',
    line: 'Your account will be blocked today unless you share the OTP',
    title: 'KYC / account block',
    say: 'Your bank account, PAN or SIM will be blocked today unless you update KYC through a link or give the OTP.',
    tell: 'Banks never ask for OTP, PIN or CVV, and never block accounts over a phone call.',
    do: 'Call the bank on the number printed on your card.',
  },
  {
    id: 'electricity_disconnection',
    icon: 'alert',
    tag: 'money',
    line: 'Pay this “officer” now or the power goes off tonight',
    title: 'Electricity cut tonight',
    say: 'Your power will be cut tonight for an unpaid bill; call this officer or pay through this app now.',
    tell: 'Electricity boards don’t disconnect through a call to your mobile.',
    do: 'Check the bill on the official app or office. Never install an app they name.',
  },
  {
    id: 'otp_upi_pin',
    icon: 'stop',
    tag: 'phone',
    line: '“Tell me the OTP” or “enter your PIN to receive money”',
    title: 'OTP or UPI PIN',
    say: '“Tell me the OTP you just received” or “enter your PIN to receive money.”',
    tell: 'You never need a PIN to receive money. An OTP is like the key to your account.',
    do: 'Never share. Not even with someone who says they’re from the bank.',
  },
  {
    id: 'remote_access_app',
    icon: 'alert',
    tag: 'phone',
    line: 'Install AnyDesk so they can “help” with a refund',
    title: 'Screen-sharing apps',
    say: 'Install AnyDesk, TeamViewer or “QuickSupport” so they can help with a refund or KYC.',
    tell: 'These apps let a stranger control the phone, including the bank app.',
    do: 'Don’t install. If installed, uninstall and call the bank.',
  },
  {
    id: 'relative_in_trouble',
    icon: 'heart',
    tag: 'urgent',
    line: 'A grandchild’s voice in trouble: send money, tell no one',
    title: 'Relative in trouble (voice clone)',
    say: 'A grandchild or child crying: accident, arrest, hospital. Send money now, don’t tell mum and dad.',
    tell: 'AI can copy a voice from a short clip. The secrecy is the giveaway.',
    do: 'Hang up and call that relative on their own number. Agree a family code word.',
  },
  {
    id: 'lottery_prize',
    icon: 'alert',
    tag: 'money',
    line: 'You won something; just pay a small fee first',
    title: 'Lottery, refund, easy money',
    say: 'You won a prize, a tax refund or a part-time job; pay a small fee or deposit first.',
    tell: 'Real winnings and refunds never need a fee first.',
    do: 'Ignore. Never pay to receive money.',
  },
];

const TAGS = { urgent: 'Threat', money: 'Asks for money', phone: 'Phone trick' };
const shareUrl = (s) =>
  `https://wa.me/?text=${encodeURIComponent(`${s.title}: ${s.say}\nThe giveaway: ${s.tell}\nWhat to do: ${s.do}\n(Shared from Second Voice)`)}`;

/** "Send this warning to Amma": spoken aloud on the elder's phone, in their language. */
function SendWarning({ scam, state }) {
  const h = state?.household;
  const [status, setStatus] = useState('');
  if (!h) return null;
  const text = spokenWarning(scam.id, h.elderLang);
  const paired = state.devices.length > 0;
  if (!text)
    return <p className="muted small">Spoken warnings for {h.elderLangName} are coming soon (ready in English, Hindi and Tamil).</p>;

  async function send() {
    setStatus('sending');
    try {
      const r = await familyApi.reply(null, text);
      setStatus(r.deliveredLive ? `✓ ${h.elderName} is hearing it now.` : `✓ Sent. ${h.elderName} will hear it when Second Voice is next open.`);
    } catch {
      setStatus('Could not send. Check the connection.');
    }
  }

  return (
    <div className="send-warning">
      <button type="button" className="btn primary block" disabled={!paired || status === 'sending'} onClick={send}>
        <Icon name="send" /> {status === 'sending' ? 'Sending…' : `Send this warning to ${h.elderName}`}
      </button>
      <p className="muted small">
        {!paired
          ? `Connect ${h.elderName}’s phone first.`
          : status && status !== 'sending'
            ? status
            : `${h.elderName} hears it spoken in ${h.elderLangName}: “${text}”`}
      </p>
    </div>
  );
}

export default function Library({ state }) {
  return (
    <div className="f-page">
      <div className="f-top">
        <div className="grow">
          <h1>Scam guide</h1>
          <p className="sub">What callers say, the giveaway, and what to do. Share with your parents.</p>
        </div>
      </div>
      {SCAMS.map((s) => (
        <details key={s.title} className="card-f lib-card">
          <summary>
            <span className={`lead ${s.icon === 'stop' ? 'scam' : 'sus'}`}>
              <Icon name={s.icon} />
            </span>
            <span className="grow">
              <span className="lib-title">
                {s.title} <span className={`lib-tag ${s.tag}`}>{TAGS[s.tag]}</span>
              </span>
              <span className="lib-line">{s.line}</span>
            </span>
            <a
              className="lib-share"
              href={shareUrl(s)}
              target="_blank"
              rel="noreferrer"
              aria-label={`Share “${s.title.replace(/[“”]/g, '')}” on WhatsApp`}
              onClick={(e) => e.stopPropagation()}
            >
              <Icon name="share" size={18} />
            </a>
          </summary>
          <dl>
            <dt>What they say</dt>
            <dd>{s.say}</dd>
            <dt>The giveaway</dt>
            <dd>{s.tell}</dd>
            <dt>What to do</dt>
            <dd>{s.do}</dd>
          </dl>
          <SendWarning scam={s} state={state} />
          <a
            className="btn ghost"
            style={{ marginTop: 12 }}
            href={shareUrl(s)}
            target="_blank"
            rel="noreferrer"
          >
            <Icon name="share" /> Share on WhatsApp
          </a>
        </details>
      ))}
      <div className="card-f">
        <h2>If money was already sent</h2>
        <p style={{ margin: 0 }}>
          Call <b>1930</b> immediately and report on <b>cybercrime.gov.in</b>. The faster it’s reported, the better the chance
          of freezing the money.
        </p>
      </div>
    </div>
  );
}
