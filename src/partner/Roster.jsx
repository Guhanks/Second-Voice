// Elders: safety status for households whose family agreed to share it.
// Needs help and missed check-ins come first. No moods, notes or call details.
import { useCallback, useState } from 'react';
import { partnerApi } from '../lib/partnerApi.js';
import { Empty, timeAgo } from '../family/ui.jsx';
import { Loaded, STATUS, StatusBadge, useLoad } from './common.jsx';

export default function Roster({ tick }) {
  const fn = useCallback(() => partnerApi.roster(), []);
  const state = useLoad(fn, tick);
  const [filter, setFilter] = useState('all');

  return (
    <Loaded state={state}>
      {(r) => {
        // A status that has just emptied out (live update) falls back to "All", never a blank table.
        const active = filter !== 'all' && !r.counts[filter] ? 'all' : filter;
        const shown = active === 'all' ? r.elders : r.elders.filter((e) => e.status === active);
        return (
          <>
            <header className="p-head">
              <div>
                <h1>Elders</h1>
                <p className="muted">Today’s safety status, most urgent first</p>
              </div>
            </header>
            <div className="chips p-filters" role="group" aria-label="Filter by status">
              <button type="button" className={`chip ${active === 'all' ? 'on' : ''}`} aria-pressed={active === 'all'} onClick={() => setFilter('all')}>
                All · {r.elders.length}
              </button>
              {Object.keys(STATUS)
                .filter((k) => r.counts[k])
                .map((k) => (
                  <button key={k} type="button" className={`chip ${active === k ? 'on' : ''}`} aria-pressed={active === k} onClick={() => setFilter(k)}>
                    {STATUS[k].label} · {r.counts[k]}
                  </button>
                ))}
            </div>
            <section className="card-f">
              {r.elders.length === 0 ? (
                <Empty icon="users" title="No shared status yet">
                  Families choose whether to share safety status with you when they enroll.
                </Empty>
              ) : (
                <div className="p-table-wrap">
                  <table className="p-table">
                    <thead>
                      <tr>
                        <th>Elder</th>
                        <th>Status</th>
                        <th>Check-in</th>
                        <th>Phone last active</th>
                        <th className="num">Open alerts</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map((e) => (
                        <tr key={e.ref} className={e.status === 'help' || e.status === 'missed' ? 'urgent-row' : ''}>
                          <td>
                            <b>{e.name}</b>
                            <br />
                            <span className="muted small">{e.language}</span>
                          </td>
                          <td>
                            <StatusBadge status={e.status} />
                          </td>
                          <td className="small">
                            {e.checkedInToday ? `Today, ${timeAgo(e.lastCheckin)}` : e.checkinBy ? `Expected by ${e.checkinBy}` : 'Off'}
                          </td>
                          <td className="small">{e.lastActive ? timeAgo(e.lastActive) : '–'}</td>
                          <td className="num">{e.openAlerts || '–'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {r.hidden > 0 && (
                <p className="muted small">
                  {r.hidden} {r.hidden === 1 ? 'family' : 'families'} chose not to share status. They are still protected and
                  counted in your totals.
                </p>
              )}
            </section>
          </>
        );
      }}
    </Loaded>
  );
}
