// Scam Radar: which scams are hitting this partner's elders, week by week, and in
// which languages. A rising scam comes with a ready warning to send to customers.
import { useCallback, useState } from 'react';
import { partnerApi } from '../lib/partnerApi.js';
import { SCAM_TYPE_LABEL } from '../lib/history.js';
import { SCAMS } from '../lib/scams.js';
import { Empty, Icon, timeAgo } from '../family/ui.jsx';
import { HBar, WeekBars } from './charts.jsx';
import { Loaded, fmt, useLoad } from './common.jsx';
import { CheckNumber } from '../family/Numbers.jsx';

function warningText(orgName, type) {
  const s = SCAMS.find((x) => x.id === type);
  const name = SCAM_TYPE_LABEL[type] || 'a new scam';
  const advice = s ? s.act.join('. ') : 'Never share an OTP or PIN, and never pay to "verify" anything';
  return `${orgName || 'Your bank'} alert: we are seeing more "${name}" calls this week. ${advice}. Not sure about a call? Press the Second Voice button and ask, or call your family.`;
}

export default function Radar({ tick, org }) {
  const fn = useCallback(() => partnerApi.radar(), []);
  const state = useLoad(fn, tick);
  const [copied, setCopied] = useState('');
  const [sent, setSent] = useState({}); // scam type -> result of "warn my elders"

  async function warn(type) {
    setSent((s) => ({ ...s, [type]: { busy: true } }));
    try {
      const r = await partnerApi.warn(type);
      setSent((s) => ({ ...s, [type]: r }));
    } catch (err) {
      setSent((s) => ({ ...s, [type]: { error: err.code === 'warned_recently' ? 'recent' : 'failed' } }));
    }
  }

  return (
    <Loaded state={state}>
      {(r) => {
        const rising = r.types.filter((x) => x.rising && x.type !== 'other');
        const maxLang = Math.max(1, ...r.languages.map((l) => l.checks));
        const maxWeek = Math.max(1, ...r.types.flatMap((x) => x.weekly));
        return (
          <>
            <header className="p-head">
              <div>
                <h1>Scam Radar</h1>
                <p className="muted">
                  {fmt(r.flagged)} calls flagged as scam or “be careful” in the last {r.weeks} weeks
                </p>
              </div>
            </header>

            {r.flagged === 0 ? (
              <div className="card-f">
                <Empty icon="shield" title="No scam calls yet">
                  When your elders check a call, the kind of scam (never the words) is counted here.
                </Empty>
              </div>
            ) : (
              <>
                {rising.map((x) => {
                  const before = x.weekly.slice(0, -1).reduce((a, b) => a + b, 0) / (x.weekly.length - 1);
                  const text = warningText(org?.name, x.type);
                  return (
                    <section key={x.type} className="p-rising">
                      <div className="grow">
                        <span className="badge scam">
                          <Icon name="alert" size={15} /> Rising
                        </span>
                        <h2>
                          {SCAM_TYPE_LABEL[x.type]}: {x.thisWeek} calls this week
                          {before > 0 ? `, ${Math.round((x.thisWeek / before) * 10) / 10}× the usual` : ''}
                        </h2>
                        <p className="p-warning">“{text}”</p>
                        {sent[x.type]?.elders != null && (
                          <p className="p-sent" role="status">
                            <Icon name="check" size={16} /> Spoken warning sent to {sent[x.type].elders}{' '}
                            {sent[x.type].elders === 1 ? 'elder' : 'elders'} ({sent[x.type].phones}{' '}
                            {sent[x.type].phones === 1 ? 'phone' : 'phones'} connected), each in their own language
                            {sent[x.type].live ? ` · ${sent[x.type].live} heard it just now` : ''}. A phone that is off hears it
                            when next opened, within 48 hours.
                          </p>
                        )}
                        {sent[x.type]?.error && (
                          <p className="error-msg">
                            {sent[x.type].error === 'recent'
                              ? 'Already sent recently: elders are not warned twice about the same scam within 6 hours.'
                              : 'Could not send. Check the connection and try again.'}
                          </p>
                        )}
                      </div>
                      <div className="p-rising-actions">
                        <button
                          type="button"
                          className="btn primary"
                          disabled={sent[x.type]?.busy || sent[x.type]?.elders != null}
                          onClick={() => warn(x.type)}
                        >
                          <Icon name="bell" size={18} />{' '}
                          {sent[x.type]?.busy ? 'Sending…' : sent[x.type]?.elders != null ? 'Warning sent' : 'Warn my elders (spoken)'}
                        </button>
                        <button
                          type="button"
                          className="btn ghost"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(text);
                              setCopied(x.type);
                            } catch {
                              setCopied('');
                            }
                          }}
                        >
                          <Icon name="copy" size={18} /> {copied === x.type ? 'Copied' : 'Copy text for SMS / email'}
                        </button>
                      </div>
                    </section>
                  );
                })}

                <div className="p-grid">
                  <section className="card-f">
                    <h2>By type of scam</h2>
                    <p className="muted small" style={{ marginTop: 0 }}>
                      Calls per week on one shared scale, oldest to this week (dark bar). Hover a bar for its week.
                    </p>
                    <table className="p-table">
                      <thead>
                        <tr>
                          <th>Scam</th>
                          <th>Weekly</th>
                          <th className="num">This week</th>
                          <th className="num">4 weeks</th>
                        </tr>
                      </thead>
                      <tbody>
                        {r.types.map((x) => (
                          <tr key={x.type}>
                            <td>
                              {SCAM_TYPE_LABEL[x.type] || 'Other'}
                              {x.rising && x.type !== 'other' && <span className="p-up"> ▲ rising</span>}
                            </td>
                            <td>
                              <WeekBars weekly={x.weekly} weekStarts={r.weekStarts} max={maxWeek} label={SCAM_TYPE_LABEL[x.type] || 'Other'} />
                            </td>
                            <td className="num">{x.thisWeek}</td>
                            <td className="num">{x.total}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </section>
                  <section className="card-f">
                    <h2>Calls checked by language</h2>
                    <p className="muted small" style={{ marginTop: 0 }}>
                      Elders ask in their own language; Second Voice answers in it.
                    </p>
                    {r.languages.map((l) => (
                      <div key={l.lang} className="p-lang">
                        <span>{l.name}</span>
                        <HBar value={l.checks} max={maxLang} title={`${l.name}: ${l.checks} checked, ${l.flagged} flagged`} />
                      </div>
                    ))}
                  </section>
                </div>
              </>
            )}
            <NumberNetwork tick={tick} />
          </>
        );
      }}
    </Loaded>
  );
}

// Scam Number Network: numbers families reported, flagged for everyone. Masked.
function NumberNetwork({ tick }) {
  const fn = useCallback(() => partnerApi.numbers(), []);
  const state = useLoad(fn, tick);
  return (
    <section className="card-f p-numbers">
      <h2>Scam Number Network</h2>
      <p className="muted small" style={{ marginTop: 0 }}>
        Numbers that families reported after a scam call, newest first, shared across every family and partner on Second
        Voice. Shown masked; the full number is never stored. Confirmed once 3 families report it; official 1800 / 1860
        lines can’t be flagged.
      </p>
      <div className="p-grid">
        <Loaded state={state}>
          {(n) =>
            n.numbers.length === 0 ? (
              <p className="muted">No numbers reported in the last {n.days} days.</p>
            ) : (
              <div>
                <p className="p-net-sum">
                  <b>{fmt(n.totalNumbers)}</b> numbers flagged by <b>{fmt(n.families)}</b> families in the last {n.days} days
                </p>
                <table className="p-table">
                  <thead>
                    <tr>
                      <th>Number</th>
                      <th>Scam</th>
                      <th className="num">Families</th>
                      <th className="num">Yours</th>
                      <th>Last reported</th>
                    </tr>
                  </thead>
                  <tbody>
                    {n.numbers.map((x) => (
                      <tr key={x.id || x.masked}>
                        <td className="mono">{x.masked}</td>
                        <td>{SCAM_TYPE_LABEL[x.scamType] || 'Scam'}</td>
                        <td className="num">
                          {x.families}
                          {!x.confirmed && <small className="muted"> unconfirmed</small>}
                        </td>
                        <td className="num">{x.mine}</td>
                        <td>{timeAgo(x.lastAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          }
        </Loaded>
        <div>
          <h3 style={{ marginTop: 0 }}>Check a number</h3>
          <p className="muted small" style={{ marginTop: 0 }}>
            A customer calls about a suspicious number: check it against every family’s reports.
          </p>
          <CheckNumber check={partnerApi.checkNumber} who="one of your elders" />
        </div>
      </div>
    </section>
  );
}
