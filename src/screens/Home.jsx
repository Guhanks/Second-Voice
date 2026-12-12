import { useRef } from 'react';
import { t } from '../lib/i18n.js';
import { MicIcon, ShieldIcon, CheckIcon, PhoneIcon, BookIcon, HeartIcon, CallGuardIcon } from './icons.jsx';

const LONG_PRESS_MS = 1500;

// Home: the big button is still the one thing to press. Below it, large tiles:
// "Listen to my call" (Call Guard, for a call that is happening now), then
// today's check-in, call family, stories.
// `reply`: an unplayed Telegram reply from the family (unpaired phones), shown as a banner.
export default function Home({
  lang,
  onTap,
  onLongPress,
  profile,
  checkedIn,
  onCheckin,
  onGuard,
  onStories,
  callHref,
  onConnect,
  reply,
  onPlayReply,
  playingReply,
  nudge,
}) {
  const timer = useRef(null);
  const longFired = useRef(false);
  const family = profile?.family?.[0]?.name;

  const down = () => {
    longFired.current = false;
    if (!onLongPress) return; // not a presenter phone: press and hold is just a press
    timer.current = setTimeout(() => {
      longFired.current = true;
      onLongPress();
    }, LONG_PRESS_MS);
  };
  const cancel = () => clearTimeout(timer.current);
  const click = () => {
    cancel();
    if (!longFired.current) onTap();
  };

  return (
    <main className="screen home">
      <div className="brand" aria-hidden={!family}>
        <ShieldIcon className="brand-icon" />
        <span className="brand-text">
          {family ? <span className="protected">{t(lang, 'protectedBy', { name: family })}</span> : 'Second Voice'}
          {profile?.partner && <span className="partner-line">{profile.partner.name}</span>}
        </span>
      </div>

      {reply && (
        <button type="button" className="reply-banner" onClick={onPlayReply} disabled={playingReply}>
          <HeartIcon className={`icon ${playingReply ? 'heartbeat' : ''}`} />
          <span>{t(lang, 'newMessage', { name: reply.from })}</span>
          <span className="reply-play" aria-hidden="true">
            {playingReply ? '…' : '▶'}
          </span>
        </button>
      )}

      <div className="big-btn-wrap">
        <span className="halo halo-1" aria-hidden="true" />
        <span className="halo halo-2" aria-hidden="true" />
        <button
          type="button"
          className="big-btn"
          onPointerDown={down}
          onPointerUp={cancel}
          onPointerLeave={cancel}
          onPointerCancel={cancel}
          onClick={click}
          onContextMenu={(e) => e.preventDefault()}
          aria-label={t(lang, 'tap')}
        >
          <MicIcon />
          <span className="big-btn-label">{t(lang, 'tap')}</span>
        </button>
      </div>
      {/* Two different moments, said plainly: after a call (big button) or during one (Call Guard). */}
      <p className="tap-hint">{t(lang, 'tapHint')}</p>

      <div className="tiles">
        <button type="button" className="tile guard" onClick={onGuard}>
          <CallGuardIcon className="tile-icon" />
          <span className="tile-text">
            <span>{t(lang, 'guardTile')}</span>
            <small className="tile-hint">{t(lang, 'guardHint')}</small>
          </span>
        </button>
        {profile && (
          <button type="button" className={`tile ${checkedIn ? 'done' : 'checkin'} ${nudge && !checkedIn ? 'nudge' : ''}`} onClick={onCheckin}>
            {checkedIn ? <CheckIcon className="tile-icon" /> : <HeartIcon className="tile-icon" />}
            <span>{t(lang, checkedIn ? 'checkinDone' : 'checkinTile')}</span>
          </button>
        )}
        {callHref && family && (
          <a className="tile call" href={callHref}>
            <PhoneIcon className="tile-icon" />
            <span>{t(lang, 'callTile', { name: family })}</span>
          </a>
        )}
        <button type="button" className="tile stories" onClick={onStories}>
          <BookIcon className="tile-icon" />
          <span>{t(lang, 'storiesTile')}</span>
        </button>
      </div>

      <p className="ai-notice">{t(lang, 'aiNotice')}</p>

      {!profile && (
        <button type="button" className="connect-link" onClick={onConnect}>
          Connect to family
        </button>
      )}
    </main>
  );
}
