// The Family app dashboard.
import { useState } from 'react';
import { telHref } from '../lib/http.js';
import { familyApi } from '../lib/familyApi.js';
import { Icon, MOOD, RISK, Sheet, clock, timeAgo } from './ui.jsx';
import QuickReplies from './QuickReplies.jsx';
import PushSetup from './PushSetup.jsx';
import { CheckNumber } from './Numbers.jsx';

// IST calendar day, e.g. "2026-12-13": check-ins are counted per Indian day.
const istDay = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

/** The last 7 days, oldest first: { key, letter, mood, today }. */
function weekStrip(checkins) {
  const byDay = new Map();
  for (const c of checkins) if (!byDay.has(istDay(c.createdAt))) byDay.set(istDay(c.createdAt), c.mood); // newest first
  return Array.from({ length: 7 }, (_, i) => {
    const t = Date.now() - (6 - i) * 86400000;
    const key = istDay(t);
    const letter = new Date(t).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'narrow' });
    return { key, letter, mood: byDay.get(key), today: i === 6 };
  });
}

function greeting() {
  const h = Number(new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', hour12: false }));
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export default function Home({ state, nav, refresh, offline, onLeaveDemo, enrollCode }) {
  const { household: h, me } = state;
  const [sheet, setSheet] = useState(null);
  const [invite, setInvite] = useState(null);
  // The phone most recently in use (an old, re-paired phone mustn't show as "inactive").
  const phone = [...state.devices].sort((a, b) => b.lastSeen - a.lastSeen)[0];
  const online = phone && Date.now() - phone.lastSeen < 10 * 60000;
  // A new alert, or one where money may be at risk that nobody has sorted out yet
  // (it stays on top even after it was opened once).
  const newAlert = state.alerts.find((a) => a.status === 'new') || state.alerts.find((a) => a.moneyAtRisk && a.status !== 'resolved');
  const today = state.checkedInToday ? state.checkins[0] : null;
  const weekAgo = Date.now() - 7 * 86400000;
  const checkinsWeek = state.checkins.filter((c) => c.createdAt > weekAgo).length;
  // Every scam the phone caught this week, including ones the elder chose not to share.
  const scamsWeek = Math.max(state.week.byRisk?.scam || 0, state.alerts.filter((a) => a.createdAt > weekAgo && a.risk === 'scam').length);
  const call = telHref(h.elderPhone);
  const days = weekStrip(state.checkins);
  const daysIn = days.filter((d) => d.mood).length;

  const activity = [
    ...state.alerts.map((a) => ({ kind: 'alert', t: a.createdAt, a })),
    ...state.checkins.map((c) => ({ kind: 'checkin', t: c.createdAt, c })),
  ]
    .sort((x, y) => y.t - x.t)
    .slice(0, 6);

  async function makeInvite() {
    setInvite(null);
    setSheet('invite');
    try {
      const inv = await familyApi.invite();
      setInvite(`${window.location.origin}/family/join?code=${inv.code}`);
    } catch {
      setInvite('');
    }
  }

  return (
    <div className="f-page">
      <header className="f-bar">
        <span className="f-brand">
          <Icon name="shield" size={20} /> Second Voice
        </span>
        <span className={`f-pill ${offline ? 'off' : ''}`}>
          <span className={`status-dot ${offline || !online ? 'off' : ''}`} />
          {offline ? 'Offline' : online ? `${h.elderName} · online` : h.elderName}
        </span>
      </header>
      <div className="f-top">
        <div className="grow">
          <h1>
            {greeting()}, {me.name}
          </h1>
          <p className="sub">{offline ? 'Offline: showing the last update' : `Looking after ${h.elderName} with Second Voice`}</p>
          {h.partner && (
            <span className="badge muted" style={{ marginTop: 6 }}>
              <Icon name="shield" size={15} /> Offered by {h.partner.name}
            </span>
          )}
        </div>
      </div>

      {me.demo && (
        <div className="note" style={{ marginBottom: 14 }}>
          <b>Demo family.</b> Look around: open the alert, send a message, check the scam guide.{' '}
          <a href="/family" onClick={(e) => (e.preventDefault(), onLeaveDemo?.())}>
            Set up my own →
          </a>
        </div>
      )}

      {enrollCode && !h.partner && (
        <div className="note" style={{ marginBottom: 14 }}>
          You opened a partner’s enrollment link, but this phone already looks after {h.elderName}.{' '}
          {me.demo ? (
            <a href="/family" onClick={(e) => (e.preventDefault(), onLeaveDemo?.())}>
              Leave the demo and enroll →
            </a>
          ) : (
            'To enroll another parent, open the link on a phone that isn’t signed in.'
          )}
        </div>
      )}

      {newAlert && (
        <button
          type="button"
          className={`urgent ${newAlert.risk === 'scam' ? '' : 'amber'} ${newAlert.moneyAtRisk ? 'money' : ''}`}
          onClick={() => nav(`/family/alert/${newAlert.id}`)}
        >
          <Icon name={RISK[newAlert.risk].icon} size={34} />
          <span className="grow">
            <strong>
              {newAlert.moneyAtRisk ? `🚨 ${h.elderName}: money may be at risk` : `${h.elderName}: ${RISK[newAlert.risk].label.toLowerCase()} call`} ·{' '}
              {timeAgo(newAlert.createdAt)}
            </strong>
            <span className="clamp">{newAlert.summary || newAlert.reason}</span>
          </span>
        </button>
      )}
      {today?.needsHelp && (
        <button type="button" className="urgent" onClick={() => call && (window.location.href = call)}>
          <Icon name="heart" size={34} />
          <span className="grow">
            <strong>{h.elderName} said they’re not well</strong>
            {today.note}
          </span>
        </button>
      )}

      <section className="card-f protect-hero" aria-label={`${h.elderName}'s protection`}>
        <div className="elder-hero">
          <div className="avatar" aria-hidden="true">
            {h.elderName.slice(0, 1).toUpperCase()}
          </div>
          <div className="grow">
            <h2>{h.elderName}</h2>
            {phone ? (
              <span className="hero-pill on">
                <span className="status-dot" /> Protected
              </span>
            ) : (
              <span className="hero-pill">
                <span className="status-dot off" /> Not connected yet
              </span>
            )}
          </div>
        </div>
        <div className="hero-tags">
          <span>Speaks {h.elderLangName}</span>
          {phone && <span>Phone active {timeAgo(phone.lastSeen)}</span>}
          <button type="button" onClick={() => nav('/family/settings#voice')}>
            <Icon name="mic" size={14} /> {state.voice ? 'Your voice message is ready' : 'Add your voice'}
          </button>
        </div>
        {!phone && (
          <button type="button" className="btn amber block" style={{ marginTop: 14 }} onClick={() => nav('/family/connect')}>
            <Icon name="qr" /> Connect {h.elderName}’s phone
          </button>
        )}
      </section>

      <div className={`card-f checkin-card ${today ? (today.needsHelp ? 'help' : 'done') : 'waiting'}`}>
        <div className="row between">
          <h2 style={{ margin: 0 }}>Today’s check-in</h2>
          {h.checkinBy && <span className="muted small">expected by {h.checkinBy}</span>}
        </div>
        {today ? (
          <div className="row" style={{ marginTop: 10 }}>
            <span style={{ fontSize: 30 }} aria-hidden="true">
              {MOOD[today.mood]?.emoji}
            </span>
            <div className="grow">
              <b>{MOOD[today.mood]?.label}</b> <span className="muted small">· {timeAgo(today.createdAt)}</span>
              {today.note && <div className="small">{today.note}</div>}
            </div>
          </div>
        ) : (
          <p className="muted" style={{ marginBottom: 0 }}>
            No check-in yet today.{' '}
            {h.checkinBy ? `If there’s none by ${h.checkinBy}, you’ll be notified.` : 'Reminders are off.'}
          </p>
        )}
        <div className="week-strip" role="img" aria-label={`Checked in on ${daysIn} of the last 7 days`}>
          {days.map((d) => (
            <span key={d.key} className={`day ${d.mood ? `in ${MOOD[d.mood]?.cls || ''}` : d.today ? 'today' : ''}`}>
              <i>{d.mood ? <Icon name="check" size={14} /> : null}</i>
              {d.letter}
            </span>
          ))}
        </div>
        <p className="muted small week-note">
          {daysIn} of the last 7 days
        </p>
      </div>

      <div className="actions">
        <a className="action primary" href={call || undefined} onClick={(e) => !call && (e.preventDefault(), nav('/family/settings'))}>
          <Icon name="phone" /> {call ? `Call ${h.elderName}` : `Add ${h.elderName}’s number`}
        </a>
        <button type="button" className="action" onClick={() => setSheet('message')} disabled={!phone}>
          <Icon name="send" /> Send a message
        </button>
        <button type="button" className="action" onClick={() => nav('/family/settings#voice')}>
          <Icon name="mic" /> {state.voice ? 'Your voice message' : 'Record your voice'}
        </button>
        <button type="button" className="action" onClick={makeInvite}>
          <Icon name="users" /> Invite family
        </button>
      </div>

      {!me.pushOn && (
        <>
          <p className="section-title">Alerts on this phone</p>
          <PushSetup />
        </>
      )}

      <p className="section-title">This week</p>
      <div className="stats">
        <div className="stat ink">
          <span className="stat-icon">
            <Icon name="shield" size={18} />
          </span>
          <b>{state.week.checks}</b>
          <span>calls checked</span>
        </div>
        <div className={`stat ${scamsWeek ? 'scam' : 'calm'}`}>
          <span className="stat-icon">
            <Icon name="stop" size={18} />
          </span>
          <b>{scamsWeek}</b>
          <span>scams flagged</span>
        </div>
        <div className="stat safe">
          <span className="stat-icon">
            <Icon name="heart" size={18} />
          </span>
          <b>{checkinsWeek}</b>
          <span>check-ins</span>
        </div>
      </div>

      <p className="section-title">Recent</p>
      <div className="card-f" style={{ paddingTop: 4, paddingBottom: 4 }}>
        {activity.length === 0 && <p className="muted">Nothing yet. Alerts and check-ins from {h.elderName} will appear here.</p>}
        {activity.map((x) =>
          x.kind === 'alert' ? (
            <button key={x.a.id} type="button" className="item" onClick={() => nav(`/family/alert/${x.a.id}`)}>
              <span className={`lead ${RISK[x.a.risk].cls}`}>
                <Icon name={RISK[x.a.risk].icon} />
              </span>
              <span className="grow">
                <b>{RISK[x.a.risk].label} call</b>
                <span className="clamp muted small">{x.a.summary || x.a.reason}</span>
              </span>
              <span className="when">{timeAgo(x.t)}</span>
            </button>
          ) : (
            <div key={x.c.id} className="item" style={{ cursor: 'default' }}>
              <span className={`lead ${MOOD[x.c.mood].cls}`}>{MOOD[x.c.mood].emoji}</span>
              <span className="grow">
                <b>Check-in: {MOOD[x.c.mood].label.toLowerCase()}</b>
                {x.c.note && <span className="clamp muted small">{x.c.note}</span>}
              </span>
              <span className="when">{clock(x.t)}</span>
            </div>
          ),
        )}
      </div>

      <p className="section-title">Is this number a scam?</p>
      <div className="card-f">
        <p className="muted small" style={{ marginTop: 0 }}>
          Check a number against every family’s reports before you or {h.elderName} call it back.
        </p>
        <CheckNumber />
      </div>

      {sheet === 'message' && (
        <Sheet title={`Message ${h.elderName}`} onClose={() => setSheet(null)}>
          <p className="muted small">They’ll hear it spoken aloud in {h.elderLangName} on their phone.</p>
          <QuickReplies lang={h.elderLang} elderName={h.elderName} onSent={refresh} />
        </Sheet>
      )}
      {sheet === 'invite' && (
        <Sheet title="Invite family" onClose={() => setSheet(null)}>
          <p className="muted">Anyone with this link can join and get {h.elderName}’s alerts. It works once, for 2 days: make a new link for each person.</p>
          {invite === null ? (
            <div className="spin" />
          ) : invite ? (
            <div className="stack">
              <p className="quote small" style={{ wordBreak: 'break-all' }}>
                {invite}
              </p>
              <div className="btn-row">
                <button type="button" className="btn ghost" onClick={() => navigator.clipboard?.writeText(invite)}>
                  <Icon name="copy" /> Copy
                </button>
                <a
                  className="btn green"
                  href={`https://wa.me/?text=${encodeURIComponent(`Join me in looking after ${h.elderName} on Second Voice: ${invite}`)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Icon name="share" /> WhatsApp
                </a>
              </div>
            </div>
          ) : (
            <p className="error-msg">Could not create an invite.</p>
          )}
        </Sheet>
      )}
    </div>
  );
}
