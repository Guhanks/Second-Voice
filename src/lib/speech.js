// Speech recognition (Web Speech API) tuned for elderly speakers:
// - the mic stays open until 3 s of silence AFTER speech (people pause mid-sentence)
// - up to 20 s of initial silence before giving up
// - Chrome ends continuous sessions on its own; we quietly restart
// - average confidence below MIN_CONFIDENCE is treated as a failure, never a guess

export const MIN_CONFIDENCE = 0.6;

const getSR = () => (typeof window === 'undefined' ? null : window.SpeechRecognition || window.webkitSpeechRecognition);

export const sttSupported = () => !!getSR();

/**
 * Listen for one utterance.
 * Resolves (never rejects) with { status, transcript, confidence } where status is
 * 'ok' | 'nospeech' | 'unclear' | 'denied' | 'network' | 'unsupported' | 'error' | 'aborted'
 * and confidence is a 0..1 average, or null when the engine did not report one.
 */
export function listen({ lang, silenceMs = 3000, maxWaitMs = 20000, maxTotalMs = 60000, signal, onInterim, onActivity } = {}) {
  return new Promise((resolve) => {
    const SR = getSR();
    if (!SR) return resolve({ status: 'unsupported', transcript: '', confidence: null });
    if (signal?.aborted) return resolve({ status: 'aborted', transcript: '', confidence: null });

    const finals = [];
    const confs = [];
    let interim = '';
    let rec = null;
    let heard = false;
    let stopping = false;
    let settled = false;
    let endStatus = 'ok';
    let fatal = null;
    let restarts = 0;
    let silenceTimer = null;

    const waitTimer = setTimeout(() => {
      if (!heard) stop('nospeech');
    }, maxWaitMs);
    // Hard cap: a TV or the scammer on speakerphone can keep "speech" going forever.
    const totalTimer = setTimeout(() => stop('ok'), maxTotalMs);

    function settle(status) {
      if (settled) return;
      settled = true;
      clearTimeout(waitTimer);
      clearTimeout(totalTimer);
      clearTimeout(silenceTimer);
      signal?.removeEventListener('abort', onAbort);
      const transcript = `${finals.join(' ')} ${interim}`.replace(/\s+/g, ' ').trim();
      const reported = confs.filter((c) => c > 0);
      // Some engines report 0 for every result; that means "unknown", not "wrong".
      const confidence = reported.length ? reported.reduce((a, b) => a + b, 0) / reported.length : null;
      if (status === 'ok' && !transcript) status = heard ? 'unclear' : 'nospeech';
      resolve({ status, transcript, confidence });
    }

    function stop(status) {
      if (stopping) return;
      stopping = true;
      endStatus = status;
      try {
        rec?.stop(); // lets the engine deliver its final result, then fires onend
      } catch {
        /* already stopped */
      }
      setTimeout(() => settle(endStatus), 2000); // in case onend never fires
    }

    function onAbort() {
      stopping = true;
      try {
        rec?.abort();
      } catch {
        /* ignore */
      }
      settle('aborted');
    }
    signal?.addEventListener('abort', onAbort);

    function armSilence() {
      clearTimeout(silenceTimer);
      silenceTimer = setTimeout(() => stop('ok'), silenceMs);
    }

    function start() {
      rec = new SR();
      rec.lang = lang;
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      rec.onresult = (e) => {
        let live = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          if (r.isFinal) {
            finals.push(r[0].transcript);
            confs.push(r[0].confidence);
          } else {
            live += r[0].transcript;
          }
        }
        interim = live;
        heard = true;
        onInterim?.(`${finals.join(' ')} ${interim}`.trim());
        onActivity?.();
        armSilence();
      };

      rec.onerror = (e) => {
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed' || e.error === 'audio-capture') fatal = 'denied';
        else if (e.error === 'network') fatal = 'network';
        else if (e.error === 'language-not-supported') fatal = 'unsupported';
        // 'no-speech' and 'aborted' are handled by our own timers.
      };

      rec.onend = () => {
        if (settled) return;
        if (stopping) return settle(endStatus);
        if (fatal) return settle(fatal);
        // Engine stopped by itself (common on Android). Keep any unfinished words, then restart.
        if (interim) {
          finals.push(interim);
          confs.push(0);
          interim = '';
        }
        if (restarts++ < 25) {
          try {
            start();
            return;
          } catch {
            /* fall through */
          }
        }
        settle(heard ? 'ok' : 'nospeech');
      };

      rec.start();
    }

    try {
      start();
    } catch {
      settle('error');
    }
  });
}
