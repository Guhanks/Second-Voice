import { useEffect, useRef, useState } from 'react';
import { deleteVoice, loadVoice, playVoice, saveVoice } from '../lib/voiceStore.js';

const MAX_RECORD_S = 30;

// Record / play / delete the family's Trusted Voice message. Used by Settings and the setup wizard.
// The recording stays on this device (IndexedDB) and is never uploaded.
export default function TrustedVoice({ onChange, onMessage }) {
  const [hasRecording, setHasRecording] = useState(false);
  const [recording, setRecording] = useState(false);
  const [secs, setSecs] = useState(0);
  const recRef = useRef(null);
  const playRef = useRef(null);

  const report = (has) => {
    setHasRecording(has);
    onChange?.(has);
  };

  useEffect(() => {
    loadVoice().then((b) => report(!!b));
    // Leaving the page: stop any recording (frees the mic) and playback.
    return () => {
      const r = recRef.current;
      if (r?.mr.state === 'recording') r.mr.stop();
      clearInterval(r?.tick);
      playRef.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function startRecording() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      const mr = new MediaRecorder(stream);
      const chunks = [];
      mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      mr.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        clearInterval(recRef.current?.tick);
        setRecording(false);
        await saveVoice(new Blob(chunks, { type: mr.mimeType || 'audio/webm' }));
        report(true);
        onMessage?.('Voice message saved on this phone only.');
      };
      mr.start();
      setSecs(0);
      setRecording(true);
      const startedAt = Date.now();
      const tick = setInterval(() => {
        const s = Math.floor((Date.now() - startedAt) / 1000);
        setSecs(s);
        if (s >= MAX_RECORD_S && mr.state === 'recording') mr.stop();
      }, 250);
      recRef.current = { mr, tick };
    } catch {
      onMessage?.('Could not use the microphone. Allow microphone access and try again.');
    }
  }

  const stopRecording = () => recRef.current?.mr.state === 'recording' && recRef.current.mr.stop();

  const play = () => {
    playRef.current?.abort(); // never overlap two playbacks
    playRef.current = new AbortController();
    playVoice(playRef.current.signal);
  };

  return (
    <div className="row">
      {!recording ? (
        <button type="button" onClick={startRecording}>
          ● {hasRecording ? 'Record again' : 'Record'}
        </button>
      ) : (
        <button type="button" className="danger" onClick={stopRecording}>
          ■ Stop ({MAX_RECORD_S - secs}s left)
        </button>
      )}
      {hasRecording && !recording && (
        <>
          <button type="button" className="secondary" onClick={play}>
            ▶ Play
          </button>
          <button
            type="button"
            className="secondary"
            onClick={async () => {
              await deleteVoice();
              report(false);
            }}
          >
            Delete
          </button>
        </>
      )}
    </div>
  );
}
