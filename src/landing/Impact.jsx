// /impact: anonymous totals across all households (no words, no names).
import { useEffect, useState } from 'react';
import './landing.css';
import { LANGS } from '../lib/languages.js';
import { api } from '../lib/http.js';

export default function Impact() {
  const [s, setS] = useState(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    document.title = 'Second Voice: impact';
    const load = () => api('/api/impact').then(setS).catch(() => setError(true));
    load();
    const id = setInterval(load, 15000);
    return () => clearInterval(id);
  }, []);

  const byLang = s ? Object.entries(s.byLanguage).sort((a, b) => b[1] - a[1]) : [];
  const total = s?.checks || 0;
  return (
    <div className="lp">
      <div className="lp-wrap">
        <nav className="lp-nav">
          <a className="lp-logo" href="/" style={{ textDecoration: 'none' }}>
            Second Voice
          </a>
          <span className="small-link">Live · anonymous totals</span>
        </nav>
        <section className="lp-section" style={{ paddingTop: 20 }}>
          <h2>Impact</h2>
          <p className="sub">
            Counted without words or names: only the verdict, the language and how long the answer took.
            {s?.since ? ` Since ${new Date(s.since).toLocaleDateString('en-IN', { dateStyle: 'medium' })}.` : ''}
          </p>
          {error && !s && <p>Couldn’t load the numbers.</p>}
          {s && (
            <>
              <div className="lp-numbers">
                <div>
                  <b>{s.checks}</b>
                  <span>calls checked</span>
                </div>
                <div>
                  <b>{s.byRisk.scam || 0}</b>
                  <span>scams flagged</span>
                </div>
                <div>
                  <b>{s.medianVerdictSeconds != null ? `${s.medianVerdictSeconds} s` : '–'}</b>
                  <span>median time to a spoken answer</span>
                </div>
                <div>
                  <b>{s.households}</b>
                  <span>families protecting a parent ({s.familyMembers} members)</span>
                </div>
                <div>
                  <b>{s.alertsSent}</b>
                  <span>family alerts sent with consent</span>
                </div>
                <div>
                  <b>{s.medianReplyMinutes != null ? `${s.medianReplyMinutes} min` : '–'}</b>
                  <span>median time for family to respond ({s.alertsAnswered} answered)</span>
                </div>
              </div>
              <h2 style={{ marginTop: 40, fontSize: 26 }}>Languages</h2>
              <div className="lp-langs">
                {byLang.length === 0 && <span>No checks yet</span>}
                {byLang.map(([code, n]) => (
                  <span key={code}>
                    {LANGS[code]?.native || code} · {Math.round((n / Math.max(1, total)) * 100)}%
                  </span>
                ))}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
