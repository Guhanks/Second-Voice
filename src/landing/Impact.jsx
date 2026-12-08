// /impact: anonymous totals across all households (no words, no names).
import { useEffect, useState } from 'react';
import './landing.css';
import { LANGS } from '../lib/languages.js';
import { api } from '../lib/http.js';

export default function Impact() {
  const [s, setS] = useState(null);
  const [error, setError] = useState(false);
  const [evalSum, setEvalSum] = useState(null);

  useEffect(() => {
    document.title = 'Second Voice: impact';
    const load = () => api('/api/impact').then(setS).catch(() => setError(true));
    load();
    api('/eval-summary.json').then(setEvalSum).catch(() => {});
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
                <div>
                  <b>{s.liveCatches ?? 0}</b>
                  <span>scams stopped by Call Guard while the call was still on</span>
                </div>
                <div>
                  <b>{s.network?.numbers ?? 0}</b>
                  <span>scam numbers flagged for everyone ({s.network?.families ?? 0} families reporting)</span>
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
          {evalSum?.text && (
            <>
              <h2 style={{ marginTop: 40, fontSize: 26 }}>How we test</h2>
              <p className="sub">
                {evalSum.text.cases} test calls in {evalSum.text.languages} languages
                {evalSum.audio ? `, plus ${evalSum.audio.cases} recorded voice clips (half with background noise)` : ''}, run through the
                real system on {new Date(evalSum.runAt).toLocaleDateString('en-IN', { dateStyle: 'medium' })}. Written by us and
                voiced by AI: real elderly voices are the next test.
              </p>
              <div className="lp-numbers">
                <div>
                  <b>
                    {evalSum.text.missed} / {evalSum.text.scams}
                  </b>
                  <span>scams missed (rated “safe”)</span>
                </div>
                <div>
                  <b>
                    {evalSum.text.falseAlarms} / {evalSum.text.legit}
                  </b>
                  <span>genuine calls wrongly called a scam</span>
                </div>
                <div>
                  <b>{evalSum.text.rupeesPerCheck != null ? `₹${evalSum.text.rupeesPerCheck}` : '–'}</b>
                  <span>AI cost per check at Google’s paid price</span>
                </div>
                {evalSum.audio && (
                  <div>
                    <b>
                      {evalSum.audio.missed} / {evalSum.audio.scams}
                    </b>
                    <span>scams missed in recorded voice clips</span>
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
