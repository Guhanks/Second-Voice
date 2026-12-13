// Alerts inbox and alert detail.
import { useEffect, useRef, useState } from 'react';
import { LANGS } from '../lib/languages.js';
import { telHref } from '../lib/http.js';
import { familyApi } from '../lib/familyApi.js';
import { Empty, Icon, RISK, RiskBadge, clock, timeAgo } from './ui.jsx';
import QuickReplies from './QuickReplies.jsx';
import { ReportNumber } from './Numbers.jsx';
import { SCAMS } from '../lib/scams.js';
import { speak, stopSpeaking } from '../lib/tts.js';

/** The alert read aloud, for a family member who can't look at the screen. */
function ListenButton({ alert, elderName }) {
  const [on, setOn] = useState(false);
  const run = useRef(null);
  useEffect(() => () => (run.current?.abort(), stopSpeaking()), []);

  async function listen() {
    if (on) {
      run.current?.abort();
      stopSpeaking();
      return setOn(false);
    }
    const ctl = new AbortController();
    run.current = ctl;
    setOn(true);
    const what = alert.risk === 'scam' ? 'got a scam call' : alert.risk === 'suspicious' ? 'got a suspicious call' : 'checked a call';
    const intro = [
      alert.moneyAtRisk ? `Urgent. Money may be at risk. Call ${elderName} now.` : '',
      `${elderName} ${what}, ${timeAgo(alert.createdAt)}.`,
      alert.summary || '',
      alert.reason && alert.reason !== alert.summary ? alert.reason : '',
      alert.transcript ? `In ${elderName}'s own words:` : '',
    ]
      .filter(Boolean)
      .join(' ');
    await speak(intro, 'en', { signal: ctl.signal });
    // Then the parent's own words, in their language.
    if (!ctl.signal.aborted && alert.transcript) await speak(alert.transcript, LANGS[alert.language] ? alert.language : 'en', { signal: ctl.signal });
    if (run.current === ctl) setOn(false);
  }

  return (
    <button type="button" className="listen-btn" onClick={listen} aria-pressed={on}>
      <Icon name={on ? 'x' : 'play'} size={18} /> {on ? 'Stop' : 'Listen'}
    </button>
  );
}

const SCAM_TITLE = Object.fromEntries(SCAMS.map((s) => [s.id, s.title.replace(/"/g, '')]));
const FILTERS = [
  ['all', 'All', () => true],
  ['open', 'Needs action', (a) => a.status !== 'resolved'],
  ['done', 'Sorted out', (a) => a.status === 'resolved'],
];

export function AlertsList({ state, nav }) {
  const { alerts, household: h } = state;
  const [filter, setFilter] = useState('all');
  const shown = alerts.filter(FILTERS.find(([k]) => k === filter)[2]);
  return (
    <div className="f-page">
      <div className="f-top">
        <div className="grow">
          <h1>Alerts</h1>
          <p className="sub">Sent only when {h.elderName} says “yes, tell my family”</p>
        </div>
      </div>
      {alerts.length > 0 && (
        <div className="filter-chips" role="group" aria-label="Show">
          {FILTERS.map(([k, label, test]) => (
            <button key={k} type="button" className={filter === k ? 'on' : ''} aria-pressed={filter === k} onClick={() => setFilter(k)}>
              {label} <span>{alerts.filter(test).length}</span>
            </button>
          ))}
        </div>
      )}
      <div className="card-f" style={{ paddingTop: 4, paddingBottom: 4 }}>
        {alerts.length === 0 ? (
          <Empty icon="shield" title="No alerts">
            When {h.elderName} checks a suspicious call and agrees to tell you, it shows up here and on your phone.
          </Empty>
        ) : shown.length === 0 ? (
          <Empty icon="check" title={filter === 'open' ? 'Nothing needs you right now' : 'Nothing sorted out yet'}>
            {filter === 'open' ? 'Every alert has been sorted out.' : 'Alerts you mark as sorted out appear here.'}
          </Empty>
        ) : (
          shown.map((a) => (
            <button key={a.id} type="button" className="item" onClick={() => nav(`/family/alert/${a.id}`)}>
              {a.status === 'new' ? <span className="dot-new" aria-label="New" /> : null}
              <span className={`lead ${RISK[a.risk].cls}`}>
                <Icon name={RISK[a.risk].icon} />
              </span>
              <span className="grow">
                <span className="row between">
                  <b>
                    {RISK[a.risk].label} call{a.moneyAtRisk && <span className="money-chip">Money at risk</span>}
                  </b>
                  <span className="when">{timeAgo(a.createdAt)}</span>
                </span>
                <span className="clamp muted small">{a.summary || a.reason}</span>
                <span className="ctx-chips">
                  {a.status === 'resolved' && <span className="ok">Sorted out</span>}
                  {SCAM_TITLE[a.scamType] && <span>{SCAM_TITLE[a.scamType]}</span>}
                  {a.live && <span>🎧 Heard live by Call Guard</span>}
                  {a.helpline && <span>☎️ Called the helpline</span>}
                  {a.risk === 'scam' && a.status !== 'resolved' && <span>📄 1930 report in one tap</span>}
                </span>
              </span>
            </button>
          ))
        )}
      </div>
      <div className="calm-card">
        <Icon name="shield" size={22} />
        <div>
          <b>Quiet means safe</b>
          <p>
            Alerts only appear when {h.elderName} chooses to tell you about a call
            {h.checkinBy ? `, or misses the ${h.checkinBy} check-in` : ''}.
          </p>
        </div>
      </div>
    </div>
  );
}

export function AlertDetail({ id, state, nav, refresh, health }) {
  const { household: h } = state;
  const [alert, setAlert] = useState(null);
  const [error, setError] = useState('');
  const [report, setReport] = useState(null);
  const [copied, setCopied] = useState(false);

  async function load() {
    try {
      let a = await familyApi.alert(id);
      if (a.status === 'new') {
        a = await familyApi.mark(id, 'seen');
        refresh();
      }
      setAlert(a);
      setError('');
    } catch {
      setError('This alert could not be loaded.');
    }
  }
  useEffect(() => {
    load();
  }, [id]);
  // Replies from other family members appear here as they arrive (state refreshes on live events).
  useEffect(() => {
    if (alert) load();
  }, [state.alerts]);

  async function prepareReport() {
    setReport('loading');
    try {
      setReport(await familyApi.report(id));
    } catch {
      setReport(null);
    }
  }

  // Golden hour: the complaint is written before anyone has to ask for it.
  useEffect(() => {
    if (alert?.moneyAtRisk && report === null) prepareReport();
  }, [alert?.id, alert?.moneyAtRisk]);

  const call = telHref(h.elderPhone);
  const emergencyOn = health?.emergencyCalls === true;

  const reportCard = alert && (
    <div className="card-f">
      <h2>{alert.moneyAtRisk ? 'Report it: 1930' : 'If money was lost: 1930'}</h2>
      <p className="muted small" style={{ marginTop: 0 }}>
        {alert.moneyAtRisk ? '' : 'Money, an OTP or a PIN already gone? Then it goes to the cyber-crime helpline, not Chakshu. '}
        We write the complaint for you. Check it, add the caller’s number, then file it on the national portal.
      </p>
      {report === null && (
        <button type="button" className="btn primary block" onClick={prepareReport}>
          <Icon name="file" /> Prepare the complaint
        </button>
      )}
      {report === 'loading' && <div className="spin" />}
      {report && report !== 'loading' && (
        <div className="stack">
          <pre className="report-text">{report.text}</pre>
          <div className="btn-row">
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                navigator.clipboard?.writeText(report.text);
                setCopied(true);
              }}
            >
              <Icon name="copy" /> {copied ? 'Copied' : 'Copy'}
            </button>
            <a className="btn primary" href={report.portal} target="_blank" rel="noreferrer">
              Open cybercrime.gov.in
            </a>
          </div>
          <p className="note">{report.note}</p>
        </div>
      )}
      {/* Real calls to the helpline stay off while the product is being tested. */}
      <button
        type="button"
        className="btn danger block"
        style={{ marginTop: 10 }}
        disabled={!emergencyOn}
        onClick={() => emergencyOn && (window.location.href = 'tel:1930')}
      >
        <Icon name="phone" /> Call 1930 cyber helpline{emergencyOn ? '' : ' (demo: does not dial)'}
      </button>
    </div>
  );

  return (
    <div className="f-page narrow-bottom">
      <div className="f-top">
        <button type="button" className="icon-btn" onClick={() => nav('/family/alerts')} aria-label="Back to alerts">
          <Icon name="back" />
        </button>
        <h1 className="grow">Alert</h1>
        {alert && <RiskBadge risk={alert.risk} />}
      </div>
      {error && <p className="error-msg">{error}</p>}
      {!alert && !error && <div className="spin" />}
      {alert && (
        <>
          <div className={`risk-hero ${RISK[alert.risk].cls}`}>
            {alert.live && <span className="live-chip">🎧 Heard live by Call Guard, during the call</span>}
            {alert.helpline && <span className="live-chip">📞 Called the phone helpline</span>}
            <span className="row between">
              <span className="small" style={{ opacity: 0.9 }}>
                {clock(alert.createdAt)} · {timeAgo(alert.createdAt)}
              </span>
              <ListenButton alert={alert} elderName={h.elderName} />
            </span>
            <h1>
              {h.elderName} {alert.risk === 'scam' ? 'got a scam call' : alert.risk === 'suspicious' ? 'got a suspicious call' : 'checked a call'}
            </h1>
            <span>{alert.summary || alert.reason}</span>
          </div>

          {alert.moneyAtRisk && (
            <div className="money-risk" role="alert">
              <strong>🚨 Money may be at risk. Act in the next hour.</strong>
              <p>
                {h.elderName} said they had already given the caller a code, PIN or bank details, or installed an app the caller asked
                for. Second Voice is telling them to cut the call, share nothing more, keep out of the bank app and switch off mobile data.
              </p>
              <ol>
                <li>Call {h.elderName} now. Make sure the scam call is cut.</li>
                <li>Call their bank’s fraud line (on the back of the card) to block cards, UPI and net banking.</li>
                <li>Report on 1930 or cybercrime.gov.in. The complaint below is already written.</li>
              </ol>
            </div>
          )}

          <div className="actions" style={{ gridTemplateColumns: '1fr', marginBottom: 14 }}>
            <a className="action primary" href={call || undefined} onClick={(e) => !call && (e.preventDefault(), nav('/family/settings'))}>
              <Icon name="phone" /> {call ? `Call ${h.elderName} now` : `Add ${h.elderName}’s number to call in one tap`}
            </a>
          </div>

          {alert.moneyAtRisk && reportCard}

          <div className="card-f">
            <h2>Why Second Voice flagged it</h2>
            <p style={{ marginTop: 0 }}>{alert.reason}</p>
            {alert.transcript && (
              <>
                <h3>
                  In {h.elderName}’s words <span className="muted small">({LANGS[alert.language]?.name || 'their language'})</span>
                </h3>
                <p className="quote">“{alert.transcript}”</p>
              </>
            )}
          </div>

          <div className="card-f">
            <h2>Talk to {h.elderName}</h2>
            <p className="muted small" style={{ marginTop: 0 }}>
              Spoken aloud on their phone in {h.elderLangName}.
            </p>
            {alert.replies.length > 0 && (
              <div className="thread" style={{ marginBottom: 12 }}>
                {alert.replies.map((r) => (
                  <div key={r.id} className="msg">
                    <b>{r.by}:</b> {r.text} <span className="muted small">· {timeAgo(r.createdAt)}</span>
                  </div>
                ))}
              </div>
            )}
            <QuickReplies lang={h.elderLang} alertId={alert.id} elderName={h.elderName} onSent={load} />
          </div>

          {alert.risk !== 'safe' && (
            <div className="card-f">
              <h2>Flag the number for every family</h2>
              <p className="muted small" style={{ marginTop: 0 }}>
                Scammers call many homes from the same number. Flag it once, and every family and partner using Second
                Voice is warned when they check it.
              </p>
              <ReportNumber scamType={alert.scamType} elderName={h.elderName} />
            </div>
          )}

          {!alert.moneyAtRisk && alert.risk !== 'safe' && <ChakshuCard alert={alert} elderName={h.elderName} />}

          {!alert.moneyAtRisk && reportCard}

          {alert.status !== 'resolved' ? (
            <button
              type="button"
              className="btn green block"
              onClick={async () => {
                try {
                  setAlert(await familyApi.mark(alert.id, 'resolved'));
                  refresh();
                } catch {
                  window.alert('Could not save. Check the connection and try again.');
                }
              }}
            >
              <Icon name="check" /> Mark as sorted out
            </button>
          ) : (
            <p className="ok-msg">✓ Marked as sorted out.</p>
          )}
        </>
      )}
    </div>
  );
}

// Sanchar Saathi (Chakshu): the Department of Telecommunications' service for reporting
// a fraud call when NO money was lost (money lost -> 1930 / cybercrime.gov.in). It has
// no API, so we write the report text, copy it, and open the official page for the
// family to file. Second Voice is independent: it only points people there.
const CHAKSHU_URL = 'https://sancharsaathi.gov.in/sfc/';
const CHAKSHU_KIND = {
  digital_arrest: 'Impersonation as a government official (police, CBI, customs)',
  fake_authority: 'Impersonation as a government official',
  parcel_drugs: 'Impersonation as a government official (courier / customs / police)',
  relative_in_trouble: 'Impersonation as a relative or friend',
  fake_kyc: 'KYC update / bank account related',
  otp_upi_pin: 'KYC update / bank account related (asked for OTP or PIN)',
  refund_cashback: 'Fake refund or cashback',
  remote_access_app: 'Asked to install a screen-sharing / remote app',
  electricity_disconnection: 'Impersonation as a service provider (electricity bill)',
  lottery_prize: 'Fake lottery, prize or gift offer',
  investment_or_job: 'Fake investment or job offer',
};

export function ChakshuCard({ alert, elderName }) {
  const [number, setNumber] = useState('');
  const [done, setDone] = useState(false);
  const when = new Date(alert.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  const text = [
    `Suspected fraud call to my parent (${elderName}). No money was lost.`,
    `Caller number: ${number.trim() || '[add the number]'}`,
    `Date and time: ${when}`,
    `Type: ${CHAKSHU_KIND[alert.scamType] || 'Suspected fraud call'}`,
    `What the caller did: ${alert.summary || alert.reason}`,
  ].join('\n');
  return (
    <div className="card-f chakshu">
      <h2>Report the number to the government</h2>
      <p className="muted small" style={{ marginTop: 0 }}>
        No money lost? Report it on <b>Sanchar Saathi → Chakshu</b>, the Government of India’s service for fraud calls. Reported
        numbers can be checked and cut off for everyone. Second Voice is independent; we write the report, you file it.
      </p>
      <label className="field">
        <span>The caller’s number</span>
        <input value={number} onChange={(e) => setNumber(e.target.value)} placeholder="+91 98XXX XXXXX" inputMode="tel" />
        <small>From {elderName}’s call history. Chakshu needs it.</small>
      </label>
      <pre className="report-text">{text}</pre>
      <div className="btn-row">
        <button
          type="button"
          className="btn primary"
          onClick={() => {
            navigator.clipboard?.writeText(text).catch(() => {});
            window.open(CHAKSHU_URL, '_blank', 'noopener');
            setDone(true);
          }}
        >
          <Icon name="copy" /> Copy and open Sanchar Saathi
        </button>
      </div>
      {done && (
        <p className="note">
          Copied. On the Chakshu page choose “Call”, pick the closest category, paste this as the description, and verify with
          your own mobile number (an OTP comes to you, not to {elderName}).
        </p>
      )}
    </div>
  );
}
