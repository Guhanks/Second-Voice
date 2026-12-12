// Partner overview: headline numbers, 30-day trend, and a live feed of checks.
import { LANGS } from '../lib/languages.js';
import { SCAM_TYPE_LABEL } from '../lib/history.js';
import { Empty, Icon, RiskBadge, timeAgo } from '../family/ui.jsx';
import { TrendChart } from './charts.jsx';
import { Loaded, Tile, fmt } from './common.jsx';

export default function Overview({ state, flash, nav }) {
  return (
    <Loaded state={state}>
      {(o) => (
        <>
          <header className="p-head">
            <div>
              <h1>Overview</h1>
              <p className="muted">Last {o.windowDays} days across {fmt(o.elders)} enrolled elders</p>
            </div>
            <div className="p-head-actions">
              {o.org.demo && (
                // Feature-phone helpline simulator: demo partners only (server/ivr.js).
                <a className="btn ghost" href="/ivr" target="_blank" rel="noreferrer">
                  <Icon name="phone" size={20} /> Test the phone helpline
                </a>
              )}
              <button type="button" className="btn ghost" onClick={() => nav('/partner/enroll')}>
                <Icon name="qr" size={20} /> Enroll families
              </button>
            </div>
          </header>

          {o.elders === 0 ? (
            <div className="card-f">
              <Empty icon="users" title="No elders enrolled yet">
                Share your enrollment link with families. Their numbers appear here as soon as they set up.
              </Empty>
              <button type="button" className="btn amber block" onClick={() => nav('/partner/enroll')}>
                Get the enrollment link
              </button>
            </div>
          ) : (
            <>
              <div className="p-tiles">
                <Tile label="Elders protected" value={fmt(o.elders)} sub={`${fmt(o.connected)} phones connected`} />
                <Tile label="Calls checked" value={fmt(o.checks)} sub={o.medianVerdictSeconds ? `Answer in ${o.medianVerdictSeconds} s (median)` : null} />
                <Tile
                  label="Scams caught"
                  value={fmt(o.byRisk.scam)}
                  sub={`${fmt(o.liveCatches || 0)} stopped during the call · + ${fmt(o.byRisk.suspicious)} told to be careful`}
                  tone="scam"
                />
                <Tile
                  label="Money at risk"
                  value={fmt(o.moneyAtRisk || 0)}
                  sub={`Code or app already given: steps spoken at once · ${fmt(o.moneyAtRiskFamilyTold || 0)} urgent family alerts`}
                  tone="scam"
                />
                <Tile
                  label="Families alerted"
                  value={fmt(o.alertsSent)}
                  sub={o.medianReplyMinutes != null ? `${fmt(o.alertsAnswered)} answered, in ${o.medianReplyMinutes} min (median)` : 'Only when the elder says yes'}
                />
                <Tile label="Checked in today" value={`${fmt(o.checkedInToday)} / ${fmt(o.connected)}`} sub="Daily voice check-in" tone="safe" />
              </div>

              <div className="p-grid">
                <section className="card-f">
                  <h2>Calls checked per day</h2>
                  <TrendChart days={o.days} />
                </section>
                <section className="card-f">
                  <h2>
                    <span className="p-dot" /> Live
                  </h2>
                  {o.recent.length === 0 ? (
                    <p className="muted">No checks yet. They appear here the moment an elder asks.</p>
                  ) : (
                    <ul className="p-feed">
                      {o.recent.map((r, i) => (
                        <li key={`${r.at}-${i}`} className={i === 0 && flash?.kind === 'check' ? 'fresh' : ''}>
                          <RiskBadge risk={r.risk} />
                          <span className="grow">
                            {r.atRisk && <span className="p-risk-chip">money at risk</span>}
                            {r.scamType ? SCAM_TYPE_LABEL[r.scamType] || 'Other' : 'Genuine call'}
                            {r.live && <span className="p-live-chip">during the call</span>}
                            {r.helpline && <span className="p-live-chip">phone helpline</span>}
                            <span className="muted small"> · {LANGS[r.language]?.name || 'Unknown language'}</span>
                          </span>
                          <span className="muted small">{timeAgo(r.at)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <button type="button" className="p-link" onClick={() => nav('/partner/radar')}>
                    Open Scam Radar →
                  </button>
                </section>
              </div>
            </>
          )}
        </>
      )}
    </Loaded>
  );
}
