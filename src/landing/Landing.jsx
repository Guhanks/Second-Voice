// The front door: what Second Voice is, and three ways in.
import { useEffect } from 'react';
import './landing.css';
import { LANGS, LANG_CODES } from '../lib/languages.js';
import { registerSW, setManifest } from '../lib/pwa.js';

const Shield = ({ size = 26 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z" fill="currentColor" opacity="0.2" />
    <path d="M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5zM8.5 12l2.5 2.5 4.5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const Ic = ({ d }) => (
  <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
    <path d={d} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export default function Landing() {
  useEffect(() => {
    setManifest('/app.webmanifest', '#0a0f1c');
    document.title = 'Second Voice: a second opinion for anyone being talked out of their money';
    registerSW();
  }, []);

  return (
    <div className="lp">
      <div className="lp-wrap">
        <nav className="lp-nav">
          <span className="lp-logo">
            <Shield /> Second Voice
          </span>
          <span className="lp-nav-links">
            <a className="small-link" href="/partner">
              For banks &amp; care homes
            </a>
            <a className="small-link" href="/family">
              Family sign-in →
            </a>
          </span>
        </nav>

        <header className="lp-hero">
          <div>
            <span className="lp-eyebrow">India Runs on Voice · for elders and their families</span>
            <h1>A second opinion for anyone being talked out of their money.</h1>
            <p className="lead">
              Scam callers pose as police, CBI or the bank and tell elders: <i>“don’t hang up, don’t tell your family.”</i>{' '}
              With Second Voice, your parent presses one button, says what’s happening in their own language, and hears
              the answer aloud. Then you’re told.
            </p>
            <div className="lp-cta">
              <a className="lp-btn primary" href="/family">
                Set up for my parent
              </a>
              <a className="lp-btn ghost" href="/app">
                Open Second Voice
              </a>
              <a className="lp-btn text" href="/app?demo=1">
                ▶ Try the demo
              </a>
            </div>
          </div>
          <div className="lp-phone" aria-hidden="true">
            <span className="ph-status">✓ Protected · Priya is connected</span>
            <div className="ph-btn">Tap to talk</div>
            <div className="ph-tiles">
              <span className="ph-guard">📞 Listen to my call</span>
              <span>💚 Check-in</span>
              <span>📞 Call Priya</span>
              <span>📖 Stories</span>
            </div>
            <div className="ph-verdict">மோசடி! This is a scam. Hang up now.</div>
          </div>
        </header>
      </div>

      <section className="lp-section">
        <div className="lp-wrap">
          <h2>Checking a call today means typing. Mid-call, an elder can’t.</h2>
          <p className="sub">
            Googling “is digital arrest real” or texting a son on WhatsApp is impossible with poor eyesight, a panicking
            mind and a stranger still talking. Second Voice turns the check into one spoken sentence.
          </p>
          <div className="lp-steps">
            <div className="lp-step">
              <span className="n">1</span>
              <b>Press one button and speak</b>
              <p>In Tamil, Hindi, Bengali or any of 13 languages, mixing in English words as people really do.</p>
            </div>
            <div className="lp-step">
              <span className="n">2</span>
              <b>Hear the answer aloud</b>
              <p>Scam or not, one fact that proves it, one thing to do, in the respectful form of their language.</p>
            </div>
            <div className="lp-step">
              <span className="n">3</span>
              <b>Family is told, with consent</b>
              <p>“Shall I tell Priya?” A spoken yes sends a free notification to her phone, with a ready 1930 report.</p>
            </div>
          </div>
          <p className="lp-quote">
            <span className="ta">“இது மோசடி. போலீஸ் phone-ல ஒருபோதும் பணம் கேட்க மாட்டாங்க. இப்பவே phone-ஐ வச்சுடுங்க.”</span>
            <br />
            <span style={{ color: 'var(--l-muted)', fontSize: 16 }}>
              “This is a scam. The police never ask for money on the phone. Hang up now.”
            </span>
          </p>
        </div>
      </section>

      <section className="lp-section lp-guard" id="call-guard">
        <div className="lp-wrap lp-guard-grid">
          <div>
            <span className="lp-eyebrow">New · Call Guard</span>
            <h2>During the call, not after.</h2>
            <p className="sub">
              The money moves while the scammer is still talking. So with the call on speaker, your parent taps{' '}
              <b>“Listen to my call”</b>. Second Voice hears both voices, and the moment the caller runs a scam script:
            </p>
            <ol className="lp-guard-steps">
              <li>
                <b>The screen turns red and the phone buzzes:</b> “End the call now.”
              </li>
              <li>
                <b>It speaks to the caller, in the caller’s language:</b> “This call sounds like a fraud. Police and banks never
                ask for money or an OTP over the phone.”
              </li>
              <li>
                <b>It tells your parent, in theirs,</b> to hang up, then asks “Shall I tell Priya?”
              </li>
            </ol>
            <p className="lp-guard-privacy">
              🔒 It listens only after a tap, only while that screen is open, and saves nothing. You get a one-line summary,
              never the call.
            </p>
          </div>
          <div className="lp-guard-phone" aria-hidden="true">
            <div className="gp-stop">!</div>
            <b>धोखा!</b>
            <span>अभी कॉल काटिए</span>
            <small>🔊 Speaking to the caller…</small>
          </div>
        </div>
        <div className="lp-wrap">
          <div className="lp-network">
            <b>Scam Number Network</b>
            <p>
              Flag the number that called your parent, and every family and bank using Second Voice is warned when they check
              it: <i>“Reported by 9 families · Digital arrest.”</i> Every family that joins makes everyone safer.
            </p>
          </div>
        </div>
      </section>

      <section className="lp-section alt">
        <div className="lp-wrap">
          <h2>One app for them. One for you.</h2>
          <p className="sub">For your parent, fewer screens is the feature. The depth lives in the family app.</p>
          <div className="lp-features">
            <div className="lp-feature">
              <div className="ic">
                <Ic d="M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5zM8.5 12l2.5 2.5 4.5-5" />
              </div>
              <b>Scam check by voice</b>
              <p>Digital arrest, fake police, parcel with drugs, KYC, OTP, screen-sharing apps. Works in a noisy room; asks three yes/no questions if speech is unclear.</p>
            </div>
            <div className="lp-feature">
              <div className="ic">
                <Ic d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0" />
              </div>
              <b>Family alerts, free</b>
              <p>A real phone notification for every family member: no Telegram, WhatsApp API or SMS costs. Reply “I’m calling you now” and it’s spoken on their phone.</p>
            </div>
            <div className="lp-feature">
              <div className="ic">
                <Ic d="M12 21s-8-5.2-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.8-8 11-8 11z" />
              </div>
              <b>Daily check-in</b>
              <p>“How are you feeling today?” Their answer reaches you; if they’re unwell, or haven’t checked in by 11:00, you know.</p>
            </div>
            <div className="lp-feature">
              <div className="ic">
                <Ic d="M2 4h7a3 3 0 0 1 3 3v14a2 2 0 0 0-2-2H2zM22 4h-7a3 3 0 0 0-3 3v14a2 2 0 0 1 2-2h8z" />
              </div>
              <b>Stories, like the radio</b>
              <p>Gentle Panchatantra, Tenali Raman and folk tales in their language, each ending with a safety tip.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="lp-section">
        <div className="lp-wrap">
          <h2>Their language, their way of speaking.</h2>
          <p className="sub">The language is recognised from the voice itself. Nobody has to pick from a list.</p>
          <div className="lp-langs">
            {LANG_CODES.map((c) => (
              <span key={c}>{LANGS[c].native}</span>
            ))}
          </div>
        </div>
      </section>

      <section className="lp-section alt" id="partners">
        <div className="lp-wrap">
          <h2>For banks, insurers and care homes.</h2>
          <p className="sub">
            Free for every elder and family. Organisations that look after many elders enroll them, and see which scams are
            hitting their people this week, without ever seeing what anyone said.
          </p>
          <div className="lp-features">
            <div className="lp-feature">
              <b>Scam Radar</b>
              <p>Live counts of scam calls by type and language, with “rising this week” alerts.</p>
            </div>
            <div className="lp-feature">
              <b>Warn every elder, out loud</b>
              <p>
                One tap and every enrolled elder’s phone speaks a warning about the rising scam, in their own language. Fixed,
                pre-written words: nobody can make an elder’s phone say anything else.
              </p>
            </div>
            <div className="lp-feature">
              <b>Safety status</b>
              <p>Who missed today’s check-in or needs help, for families who choose to share. A care home sees it before breakfast.</p>
            </div>
            <div className="lp-feature">
              <b>Impact report</b>
              <p>Scams caught, families alerted, check-in rate and time to answer, ready for a board, CSR or ESG report.</p>
            </div>
            <div className="lp-feature lp-price">
              <b>Pilot pricing</b>
              <p>
                Free for 90 days. Then <b>₹10 per protected elder per month</b> for banks and insurers, or{' '}
                <b>₹1,500 per site per month</b> for care homes and NGOs.
              </p>
            </div>
          </div>
          <div className="lp-cta" style={{ marginTop: 22 }}>
            <a className="lp-btn dark" href="/partner">
              See the partner console (demo) →
            </a>
          </div>
        </div>
      </section>

      <section className="lp-section">
        <div className="lp-wrap">
          <h2>Why it matters</h2>
          <div className="lp-numbers">
            <div>
              <b>149 M</b>
              <span>Indians aged 60+ (2022), rising to 347 M by 2050 · UNFPA India Ageing Report 2023</span>
            </div>
            <div>
              <b>₹1,935 cr</b>
              <span>lost to “digital arrest” scams in 2024 · Ministry of Home Affairs, in Parliament</span>
            </div>
            <div>
              <b>₹0</b>
              <span>to run the prototype: free AI tier, free notifications · <a href="/impact">live impact numbers</a></span>
            </div>
          </div>
        </div>
      </section>

      <div className="lp-wrap">
        <footer className="lp-foot">
          Second Voice · privacy first: calls are never recorded, a parent’s words reach family only after they say yes,
          and alerts and check-ins are deleted after 30 days. ·{' '}
          <a href="https://github.com/Guhanks/Second-Voice" target="_blank" rel="noreferrer">
            Source on GitHub
          </a>
        </footer>
      </div>
    </div>
  );
}
