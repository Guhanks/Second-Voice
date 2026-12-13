// Protected calls over WebRTC (the demo of "Second Voice carries the call").
// Audio flows phone to phone; the server only relays the two connection descriptions
// (server/calls.js). A data channel lets the elder's phone speak INTO the call: when
// Call Guard hears a scam, the caller's side plays the fixed polite goodbye and the
// call ends, as the real Second Voice line would.
import { api } from './http.js';
import { deviceApi } from './deviceApi.js';

const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
const MIC = { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } };

export const webCallSupported = () => typeof window !== 'undefined' && !!window.RTCPeerConnection && !!navigator.mediaDevices?.getUserMedia;

/** Wait until every network address is gathered (one offer/answer, no trickling), at most `ms`. */
function gathered(pc, ms = 3500) {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      pc.removeEventListener('icegatheringstatechange', check);
      resolve();
    };
    const check = () => pc.iceGatheringState === 'complete' && done();
    const timer = setTimeout(done, ms);
    pc.addEventListener('icegatheringstatechange', check);
  });
}

function playRemote(stream) {
  const a = new Audio();
  a.autoplay = true;
  a.playsInline = true;
  a.srcObject = stream;
  a.play().catch(() => {});
  return a;
}

const stopAll = (stream) => stream?.getTracks().forEach((t) => t.stop());

/**
 * The caller's side (/call). Dials the elder through a family's link code.
 * onStatus: 'calling' | 'ringing' | 'connected' | 'secondvoice' | 'ended' | 'declined' | 'missed' | 'offline' | 'expired' | 'failed'
 * onSay({ text, lang }): Second Voice is speaking into the call.
 */
export async function dial({ code, from, onStatus, onSay }) {
  let ended = false;
  let poll = null;
  let id = null;
  const mic = await navigator.mediaDevices.getUserMedia(MIC);
  const pc = new RTCPeerConnection({ iceServers: ICE });
  mic.getTracks().forEach((t) => pc.addTrack(t, mic));
  let audio = null;
  pc.ontrack = (e) => (audio = playRemote(e.streams[0] || new MediaStream([e.track])));
  const channel = pc.createDataChannel('secondvoice');
  channel.onmessage = async (e) => {
    let m;
    try {
      m = JSON.parse(e.data);
    } catch {
      return;
    }
    if (m.type === 'say') {
      onStatus('secondvoice');
      await onSay?.(m);
      channel.readyState === 'open' && channel.send(JSON.stringify({ type: 'said' }));
      if (!ended) onStatus('connected');
    }
  };

  const finish = (status) => {
    if (ended) return;
    ended = true;
    clearInterval(poll);
    try {
      pc.close();
    } catch {
      /* closed */
    }
    stopAll(mic);
    if (audio) audio.srcObject = null;
    onStatus(status);
  };

  onStatus('calling');
  await pc.setLocalDescription(await pc.createOffer());
  await gathered(pc);
  try {
    ({ id } = await api('/api/call/ring', { method: 'POST', body: { code, from, offer: pc.localDescription.sdp } }));
  } catch (err) {
    finish(err.code === 'elder_offline' ? 'offline' : err.code === 'link_expired' ? 'expired' : 'failed');
    return { hangUp: () => {} };
  }
  onStatus('ringing');
  let answered = false;
  poll = setInterval(async () => {
    let s;
    try {
      s = await api(`/api/call/state?id=${id}`);
    } catch {
      return; // a dropped poll: try again next second
    }
    if (!answered && s.status === 'answered' && s.answer) {
      answered = true;
      await pc.setRemoteDescription({ type: 'answer', sdp: s.answer });
      onStatus('connected');
    } else if (['ended', 'declined', 'missed', 'unreachable'].includes(s.status)) finish(s.status === 'unreachable' ? 'offline' : s.status);
  }, 1000);
  pc.onconnectionstatechange = () => pc.connectionState === 'failed' && finish('failed');

  return {
    hangUp: () => {
      if (id) api('/api/call/end', { method: 'POST', body: { id } }).catch(() => {});
      finish('ended');
    },
  };
}

/**
 * The elder's side: answer an incoming protected call. Resolves with
 *  - callerVoice: a MediaStream with ONLY the caller's voice, for Call Guard (privacy:
 *    the elder's own voice is never sent for checking)
 *  - sayToCaller(text, lang): Second Voice speaks into the call; resolves once the caller heard it
 *  - muteMine(): stop sending the elder's microphone
 *  - hangUp(), and onEnded(fn) for when the caller hangs up
 */
export async function answer({ id, offer }, { silent = false } = {}) {
  const mic = await navigator.mediaDevices.getUserMedia(MIC);
  // Screening: Second Voice answers first. The elder's phone stays silent and its mic
  // off until connect(), so the caller hears only Second Voice.
  if (silent) mic.getTracks().forEach((t) => (t.enabled = false));
  const pc = new RTCPeerConnection({ iceServers: ICE });
  mic.getTracks().forEach((t) => pc.addTrack(t, mic));
  const Ctx = window.AudioContext || window.webkitAudioContext;
  const ctx = new Ctx();
  await ctx.resume().catch(() => {});
  const callerOut = ctx.createMediaStreamDestination();
  let audio = null;
  let channel = null;
  const heard = [];
  let endedFn = () => {};
  let ended = false;
  let connected = !silent;
  pc.ontrack = (e) => {
    const remote = e.streams[0] || new MediaStream([e.track]);
    audio = playRemote(remote); // the elder hears the caller
    if (silent && !connected) audio.muted = true;
    ctx.createMediaStreamSource(remote).connect(callerOut); // and Call Guard hears only the caller
  };
  let channelOpen;
  const channelReady = new Promise((resolve) => (channelOpen = resolve));
  pc.ondatachannel = (e) => {
    channel = e.channel;
    if (channel.readyState === 'open') channelOpen();
    else channel.addEventListener('open', () => channelOpen(), { once: true });
    channel.onmessage = (m) => {
      try {
        if (JSON.parse(m.data).type === 'said') heard.splice(0).forEach((fn) => fn());
      } catch {
        /* ignore */
      }
    };
  };
  await pc.setRemoteDescription({ type: 'offer', sdp: offer });
  await pc.setLocalDescription(await pc.createAnswer());
  await gathered(pc);
  await deviceApi.answerCall(id, pc.localDescription.sdp);

  const close = () => {
    if (ended) return;
    ended = true;
    try {
      pc.close();
    } catch {
      /* closed */
    }
    stopAll(mic);
    if (audio) audio.srcObject = null;
    ctx.close().catch(() => {});
  };
  pc.onconnectionstatechange = () => {
    if (['failed', 'closed'].includes(pc.connectionState) && !ended) {
      close();
      endedFn();
    }
  };

  return {
    callerVoice: callerOut.stream,
    /** false: the browser blocked audio (no tap on this page yet), so Call Guard would hear silence. */
    audioOk: ctx.state === 'running',
    /** After screening: put the caller through (the elder hears them, and they hear the elder). */
    connect: () => {
      connected = true;
      mic.getTracks().forEach((t) => (t.enabled = true));
      if (audio) audio.muted = false;
    },
    muteMine: () => mic.getTracks().forEach((t) => (t.enabled = false)),
    sayToCaller: async (text, lang) => {
      // Just answered: the line to the caller opens a moment later (wait up to 8 s).
      if (!channel || channel.readyState !== 'open') await Promise.race([channelReady, new Promise((r) => setTimeout(r, 8000))]);
      return new Promise((resolve) => {
        if (!channel || channel.readyState !== 'open') return resolve(false);
        const timer = setTimeout(() => resolve(false), 15000);
        heard.push(() => (clearTimeout(timer), resolve(true)));
        channel.send(JSON.stringify({ type: 'say', text, lang }));
      });
    },
    hangUp: () => {
      deviceApi.endCall(id);
      close();
    },
    /** The other side hung up (or the server says the call is over). */
    remoteEnded: () => {
      close();
      endedFn();
    },
    onEnded: (fn) => (endedFn = fn),
  };
}
