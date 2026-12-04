// Scam guide: the common scripts in plain words, to read and to share with parents.
import { Icon } from './ui.jsx';

const SCAMS = [
  {
    icon: 'stop',
    title: '“Digital arrest”',
    say: 'They claim to be CBI, ED, police or customs on a video call, say you are under arrest, keep you on the call for hours and demand money for a “verification account”.',
    tell: 'There is no such thing as a digital arrest. No agency arrests or investigates anyone over a video call or asks for money.',
    do: 'Hang up. Call family. Report on 1930 or cybercrime.gov.in.',
  },
  {
    icon: 'alert',
    title: 'Parcel with drugs',
    say: 'A courier (FedEx, DHL, India Post) parcel in your name has drugs or fake passports; you are “transferred” to police who ask for money.',
    tell: 'Couriers don’t transfer calls to police, and police don’t settle cases by phone payment.',
    do: 'Hang up. Never press numbers they ask you to press.',
  },
  {
    icon: 'alert',
    title: 'KYC / account block',
    say: 'Your bank account, PAN or SIM will be blocked today unless you update KYC through a link or give the OTP.',
    tell: 'Banks never ask for OTP, PIN or CVV, and never block accounts over a phone call.',
    do: 'Call the bank on the number printed on your card.',
  },
  {
    icon: 'alert',
    title: 'Electricity cut tonight',
    say: 'Your power will be cut tonight for an unpaid bill; call this officer or pay through this app now.',
    tell: 'Electricity boards don’t disconnect through a call to your mobile.',
    do: 'Check the bill on the official app or office. Never install an app they name.',
  },
  {
    icon: 'stop',
    title: 'OTP or UPI PIN',
    say: '“Tell me the OTP you just received” or “enter your PIN to receive money.”',
    tell: 'You never need a PIN to receive money. An OTP is like the key to your account.',
    do: 'Never share. Not even with someone who says they’re from the bank.',
  },
  {
    icon: 'alert',
    title: 'Screen-sharing apps',
    say: 'Install AnyDesk, TeamViewer or “QuickSupport” so they can help with a refund or KYC.',
    tell: 'These apps let a stranger control the phone, including the bank app.',
    do: 'Don’t install. If installed, uninstall and call the bank.',
  },
  {
    icon: 'heart',
    title: 'Relative in trouble (voice clone)',
    say: 'A grandchild or child crying: accident, arrest, hospital. Send money now, don’t tell mum and dad.',
    tell: 'AI can copy a voice from a short clip. The secrecy is the giveaway.',
    do: 'Hang up and call that relative on their own number. Agree a family code word.',
  },
  {
    icon: 'alert',
    title: 'Lottery, refund, easy money',
    say: 'You won a prize, a tax refund or a part-time job; pay a small fee or deposit first.',
    tell: 'Real winnings and refunds never need a fee first.',
    do: 'Ignore. Never pay to receive money.',
  },
];

export default function Library() {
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
            <span className={`lead ${s.icon === 'stop' ? 'scam' : s.icon === 'heart' ? 'sus' : 'sus'}`} style={{ width: 40, height: 40, borderRadius: 12, display: 'grid', placeItems: 'center' }}>
              <Icon name={s.icon} />
            </span>
            {s.title}
          </summary>
          <dl>
            <dt>What they say</dt>
            <dd>{s.say}</dd>
            <dt>The giveaway</dt>
            <dd>{s.tell}</dd>
            <dt>What to do</dt>
            <dd>{s.do}</dd>
          </dl>
          <a
            className="btn ghost"
            style={{ marginTop: 12 }}
            href={`https://wa.me/?text=${encodeURIComponent(`${s.title}: ${s.say}\nThe giveaway: ${s.tell}\nWhat to do: ${s.do}\n(Shared from Second Voice)`)}`}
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
