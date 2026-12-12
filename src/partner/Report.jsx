// A printable impact report for the last 30 days: for a board, CSR or ESG report.
import { useCallback } from 'react';
import { partnerApi, ORG_KINDS } from '../lib/partnerApi.js';
import { SCAM_TYPE_LABEL } from '../lib/history.js';
import { Icon } from '../family/ui.jsx';
import { Loaded, fmt, useLoad } from './common.jsx';

const date = (t) => new Date(t).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', year: 'numeric' });

export default function Report({ tick }) {
  const fn = useCallback(() => partnerApi.report(), []);
  const state = useLoad(fn, tick);
  return (
    <Loaded state={state}>
      {(r) => (
        <>
          <header className="p-head no-print">
            <div>
              <h1>Impact report</h1>
              <p className="muted">Ready to print or save as PDF</p>
            </div>
            <button type="button" className="btn primary" onClick={() => window.print()}>
              <Icon name="file" size={18} /> Print / save as PDF
            </button>
          </header>
          <article className="card-f p-report">
            <p className="p-report-kicker">Second Voice · impact report</p>
            <h2>{r.org.name}</h2>
            <p className="muted">
              {ORG_KINDS[r.org.kind]} · {date(r.period.from)} to {date(r.period.to)}
              {r.org.demo ? ' · demo data' : ''}
            </p>
            <div className="p-report-nums">
              <div>
                <b>{fmt(r.elders)}</b>
                <span>elders protected ({fmt(r.connected)} phones connected)</span>
              </div>
              <div>
                <b>{fmt(r.checks)}</b>
                <span>calls checked by voice</span>
              </div>
              <div>
                <b>{fmt(r.byRisk.scam)}</b>
                <span>
                  scam calls caught ({fmt(r.liveCatches || 0)} stopped during the call), plus {fmt(r.byRisk.suspicious)} “be
                  careful”
                </span>
              </div>
              <div>
                <b>{fmt(r.moneyAtRisk || 0)}</b>
                <span>
                  times a code or app had already gone to the caller: steps spoken at once, {fmt(r.moneyAtRiskFamilyTold || 0)}{' '}
                  urgent family alerts
                </span>
              </div>
              <div>
                <b>{fmt(r.numbersReported || 0)}</b>
                <span>scam numbers your families flagged for everyone</span>
              </div>
              <div>
                <b>{fmt(r.alertsSent)}</b>
                <span>
                  families alerted{r.medianReplyMinutes != null ? `; answered in ${r.medianReplyMinutes} min (median)` : ''}
                </span>
              </div>
              <div>
                <b>{r.medianVerdictSeconds ?? '–'} s</b>
                <span>median time to an answer</span>
              </div>
              <div>
                <b>{r.checkinRate == null ? '–' : `${Math.round(r.checkinRate * 100)}%`}</b>
                <span>of days with a daily check-in</span>
              </div>
            </div>
            <div className="p-grid">
              <div>
                <h3>Most common scams</h3>
                <table className="p-table">
                  <tbody>
                    {r.topTypes.map((x) => (
                      <tr key={x.type}>
                        <td>
                          {SCAM_TYPE_LABEL[x.type] || 'Other'}
                          {x.rising && x.type !== 'other' ? ' (rising)' : ''}
                        </td>
                        <td className="num">{x.total}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div>
                <h3>Languages</h3>
                <table className="p-table">
                  <tbody>
                    {r.languages.map((l) => (
                      <tr key={l.lang}>
                        <td>{l.name}</td>
                        <td className="num">{l.checks}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <p className="muted small">
              How these numbers are made: each time an elder checks a call, Second Voice records only the verdict, the type
              of scam, the language and how long the answer took. Calls are never recorded, and nothing anyone said is
              shared with {r.org.name}. Data older than 30 days is deleted.
            </p>
          </article>
        </>
      )}
    </Loaded>
  );
}
