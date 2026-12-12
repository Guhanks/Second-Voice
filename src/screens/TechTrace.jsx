// Mentor / tech trace: what actually ran for this verdict, step by step. Shown only on
// a phone where /app?debug=1 was opened (src/lib/debug.js), never to an elder.
// Everything comes from the verdict itself: the server's trace (model race, rules,
// cost) plus what the phone measured (recording, round trip, keyword check, failed tries).
import { costInr } from '../lib/cost.js';
import { KEYWORD_FLOOR_SCORE as FLOOR } from '../lib/keywords.js';

const sec = (ms) => `${(Math.max(0, ms || 0) / 1000).toFixed(1)} s`;
const kb = (bytes) => `${Math.round((bytes || 0) / 1024)} KB`;
const short = (model) => String(model || '?').replace(/^gemini-/, '');

const OUTCOME = {
  won: ['✓', 'answered'],
  cancelled: ['–', 'cancelled (other won)'],
  timeout: ['⏱', 'timed out'],
  overloaded: ['✗', 'busy (503)'],
  rate_limited: ['✗', 'free quota used (429)'],
  upstream_unreachable: ['✗', 'unreachable'],
  upstream_error: ['✗', 'error from Google'],
  not_found: ['✗', 'model not available'],
  bad_output: ['✗', 'failed our schema check'],
  truncated: ['✗', 'answer cut off'],
  blocked: ['✗', 'refused by safety filter'],
  not_configured: ['✗', 'key rejected'],
};

const ENGINE = {
  voice: 'Recorded audio → Gemini: speech, language and verdict in one call',
  llm: "Phone's speech recogniser → text → Gemini",
  offline: 'Offline keyword check on the phone (the AI did not answer)',
  fallback: 'Three yes/no questions (no usable speech, or the AI failed twice)',
  demo: 'Canned demo case: no AI used',
  guard: 'Call Guard: live speakerphone audio, judged a few seconds at a time',
};

const ERROR = {
  unclear: 'heard, but too unclear to judge',
  network: 'no network',
  phone_timeout: 'phone gave up waiting',
  upstream_unreachable: 'every model timed out or was unreachable',
  rate_limited: 'free quota used',
  overloaded: 'every model busy',
  not_configured: 'no AI key on the server',
};

/** One Gemini request race: who was asked, when, for how long, and how it ended. */
function Race({ race }) {
  if (!race?.attempts?.length && !race?.skipped?.length) return null;
  const attempts = race.attempts || [];
  const total = Math.max(1, race.ms || 0, ...attempts.map((a) => a.startMs + (a.ms || 0)));
  return (
    <div className="tt-race">
      {attempts.map((a, i) => {
        const [icon, label] = OUTCOME[a.outcome] || ['✗', a.outcome || 'still running'];
        const why = a.why === 'hedge' ? `hedge at ${sec(a.startMs)}` : a.why === 'fallback' ? `fallback at ${sec(a.startMs)}` : 'first';
        return (
          <div className={`tt-attempt tt-${a.outcome || 'open'}`} key={i}>
            <div className="tt-attempt-head">
              <span className="tt-model">
                {short(a.model)} <small>{why}</small>
              </span>
              <span className="tt-outcome">
                <span aria-hidden="true">{icon}</span> {label} · {sec(a.ms)}
              </span>
            </div>
            <div className="tt-track" title={`${a.model}: asked at ${sec(a.startMs)}, ${label} after ${sec(a.ms)} (limit ${sec(a.timeoutMs)})`}>
              <span
                className="tt-bar"
                style={{ left: `${(a.startMs / total) * 100}%`, width: `${Math.max(1.5, ((a.ms || 0) / total) * 100)}%` }}
              />
            </div>
          </div>
        );
      })}
      {(race.skipped || []).map((s) => (
        <p className="tt-note" key={s.model}>
          {short(s.model)}: skipped, resting after a quota limit
        </p>
      ))}
      <p className="tt-axis">
        <span>0 s</span>
        <span>
          {race.hedgeMs > 0 ? `next model asked too if no answer in ${sec(race.hedgeMs)} · ` : ''}
          {sec(total)}
        </span>
      </p>
    </div>
  );
}

const RISK = (r) => <b className={`tt-risk tt-risk-${r}`}>{r || '?'}</b>;

function ruleRows(verdict) {
  const trace = verdict.trace || {};
  const ai = trace.aiRisk;
  const rows = [];
  for (const r of trace.rules || []) {
    if (r.id === 'authority_floor')
      rows.push({
        id: 'authority_floor',
        where: 'server',
        fired: r.result === 'raised',
        text:
          r.result === 'raised'
            ? `heard "${r.heard}": a bank, police or government claim can't be verified by phone → safe raised to suspicious`
            : r.result === 'no_change'
              ? `heard "${r.heard}"; the AI already said ${ai}: nothing to change`
              : 'no bank, police or government claim heard',
      });
    if (r.id === 'number_network') {
      const n = r.number;
      const fams = n ? `${n.families} ${n.families === 1 ? 'family' : 'families'}` : '';
      rows.push({
        id: 'number_network',
        where: 'server',
        fired: r.result === 'raised',
        text:
          r.result === 'raised'
            ? `${n.masked} reported by ${fams} (confirmed) → safe raised to suspicious`
            : r.result === 'no_change'
              ? `${n.masked} reported by ${fams}${n.confirmed ? ' (confirmed)' : ''}; the AI already said ${ai}`
              : r.result === 'not_reported'
                ? `${n.masked}: not reported${n.tollFree ? ' (an official toll-free line: never flagged)' : ''}`
                : 'no phone number said in the description',
      });
    }
    if (r.id === 'clarity_gate') rows.push({ id: 'clarity_gate', where: 'server', fired: false, text: 'too little was heard: the rules did not run' });
    if (r.id === 'guard_unclear')
      rows.push({ id: 'guard_unclear', where: 'server', fired: true, text: 'audio unclear: "scam" lowered to "suspicious" (never tell a caller off on a guess)' });
  }
  const kw = verdict.kw;
  if (kw)
    rows.push({
      id: 'keyword_floor',
      where: 'phone',
      fired: kw.applied,
      text: `score ${kw.score}${kw.hits?.length ? ` (${kw.hits.join(', ')})` : ''}${
        kw.applied ? ` ≥ ${FLOOR} → safe raised to suspicious` : verdict.source === 'offline' ? ': this decided the offline answer' : kw.score >= FLOOR ? `; the AI already said ${ai || verdict.risk}` : ` < ${FLOOR}: nothing to change`
      }`,
    });
  return rows;
}

export default function TechTrace({ verdict }) {
  if (!verdict) return null;
  const trace = verdict.trace || {};
  const pipe = verdict.pipeline || {};
  const base = String(verdict.source || '').replace(/\+floor$/, '');
  const rupees = trace.costInr ?? costInr(verdict.model, verdict.tokens);
  const rules = ruleRows(verdict);
  const winner = trace.race?.attempts?.find((a) => a.outcome === 'won');
  const failedTries = [...(pipe.tries || []), ...(verdict.aiError ? [{ ...verdict.aiError, analyze: true }] : [])];

  const headline = [
    winner
      ? `${short(winner.model)} · ${sec(winner.ms)}`
      : failedTries.length
        ? `AI failed → ${base === 'offline' ? 'offline keyword check' : base === 'fallback' ? 'yes/no questions' : base}`
        : base || 'no AI',
    rupees !== null && rupees !== undefined ? `₹${rupees.toFixed(2)}` : null,
    rules.length ? `${rules.filter((r) => r.fired).length} of ${rules.length} rules fired` : null,
  ].filter(Boolean);
  // Speech-to-verdict time means nothing after questions or a canned demo (as in "How Second Voice decided").
  const showLatency = Number.isFinite(verdict.latencyMs) && !['fallback', 'demo'].includes(base);

  return (
    <details className="tech-trace" open lang="en" dir="ltr">
      <summary>
        <span className="tt-title">Tech trace</span> <span className="tt-headline">{headline.join(' · ')}</span>
      </summary>

      <section>
        <h3>Pipeline</h3>
        <ol className="tt-steps">
          {/* In the order they happened: failed AI tries first, then what decided it. */}
          {failedTries.map((f, i) => (
            <li key={i} className="tt-failed">
              {f.analyze ? 'Text check' : `Try ${i + 1}`} failed: {ERROR[f.error] || f.error}
              {f.roundTripMs ? ` after ${sec(f.roundTripMs)}` : ''}
              {f.race && <Race race={f.race} />}
            </li>
          ))}
          <li>
            {failedTries.length ? 'Then: ' : ''}
            {ENGINE[base] || `source: ${verdict.source || 'unknown'}`}
          </li>
          {pipe.audioBytes > 0 && (
            <li>
              Recorded {sec(pipe.speechMs)} → {kb(pipe.audioBytes)} WAV, 16 kHz mono → /api/listen
            </li>
          )}
          {pipe.windows > 0 && <li>{pipe.windows} call windows judged; this one decided it</li>}
          {trace.race && (
            <li>
              Server asked Gemini: {sec(trace.race.ms)}
              {pipe.roundTripMs >= trace.race.ms ? ` of a ${sec(pipe.roundTripMs)} round trip` : ''}
              <Race race={trace.race} />
            </li>
          )}
          {showLatency && <li>End of speech → verdict on screen: {sec(verdict.latencyMs)}</li>}
        </ol>
      </section>

      {rules.length > 0 && (
        <section>
          <h3>Safety rules in code (they only ever raise the risk)</h3>
          <ul className="tt-rules">
            {rules.map((r) => (
              <li key={r.id} className={r.fired ? 'fired' : ''}>
                <code>{r.id}</code> <span className="tt-where">{r.where}</span>{' '}
                <span className="tt-chip">{r.fired ? 'FIRED' : 'checked'}</span>
                <div>{r.text}</div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h3>Verdict</h3>
        <p>
          {trace.aiRisk ? (
            <>
              AI said {RISK(trace.aiRisk)} ({trace.aiScamType || 'none'}) → final {RISK(verdict.risk)} ({verdict.scam_type || 'none'})
            </>
          ) : (
            <>
              Final {RISK(verdict.risk)} ({verdict.scam_type || 'none'})
            </>
          )}
          {verdict.reply_language ? ` · reply in ${verdict.reply_language}` : ''}
        </p>
      </section>

      {verdict.tokens && (
        <section>
          <h3>Cost</h3>
          <p>
            {verdict.tokens.in} in + {verdict.tokens.out} out tokens
            {rupees !== null && rupees !== undefined ? ` → ₹${rupees.toFixed(2)} at Google's paid price` : ''} (free tier today)
          </p>
        </section>
      )}

      <p className="tt-privacy">Stored on our server: verdict, scam type, language, timing. Never the audio or the words.</p>

      <details className="tt-raw">
        <summary>Raw JSON</summary>
        <pre>{JSON.stringify({ source: verdict.source, trace: verdict.trace, kw: verdict.kw, pipeline: verdict.pipeline, aiError: verdict.aiError }, null, 2)}</pre>
      </details>
    </details>
  );
}
