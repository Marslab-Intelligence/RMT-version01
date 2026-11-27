import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AudioLines, Maximize2, Mic, MicOff, Minimize2, PhoneOff, Volume2, VolumeX, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useRemiChat } from '../../context/RemiChatContext';
import './remiVoice.css';

const API = '/api/assistant/voice';

async function readJson(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Voice mode could not connect.');
  return data;
}

function waitForIce(peer, signal) {
  if (peer.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error('Voice connection timed out.')), 10000);
    const onAbort = () => finish(signal.reason);
    const onIce = () => {
      if (peer.iceGatheringState === 'complete') finish();
    };
    function finish(error) {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      peer.removeEventListener('icegatheringstatechange', onIce);
      if (error) reject(error);
      else resolve();
    }
    signal.addEventListener('abort', onAbort, { once: true });
    peer.addEventListener('icegatheringstatechange', onIce);
    if (signal.aborted) onAbort();
    else onIce();
  });
}

function sendEvent(connection, type, fields = {}) {
  if (connection.events?.readyState !== 'open') return false;
  try {
    connection.events.send(JSON.stringify({ type, ...fields }));
    return true;
  } catch {
    return false;
  }
}

function monitorAudio(connection, stream) {
  if (!connection.audioContext) return;
  const analyzer = connection.audioContext.createAnalyser();
  analyzer.fftSize = 128;
  connection.audioContext.createMediaStreamSource(stream).connect(analyzer);
  connection.audioInputs.push({ analyzer, values: new Uint8Array(analyzer.fftSize) });
}

function RemiVoiceDialog({ onDismiss }) {
  const { authFetch } = useAuth();
  const { activeSessionId, busy, profile, saveVoiceBriefing } = useRemiChat();
  const [config, setConfig] = useState(null);
  const [voice, setVoice] = useState('');
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState('');
  const [muted, setMuted] = useState(false);
  const [quiet, setQuiet] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [captions, setCaptions] = useState({ user: '', assistant: '' });
  const [delegation, setDelegation] = useState(null);
  const [briefing, setBriefing] = useState(false);
  const dialogRef = useRef(null);
  const audio = useRef(null);
  const orb = useRef(null);
  const call = useRef(null);
  const chatId = useRef(activeSessionId);

  const closeOnServer = useCallback((id) => {
    if (id) authFetch(`${API}/sessions/${id}`, { method: 'DELETE' }).catch(() => {});
  }, [authFetch]);

  const dispose = useCallback(() => {
    const connection = call.current;
    if (!connection) return;
    call.current = null;
    connection.abort.abort();
    clearTimeout(connection.timer);
    clearInterval(connection.meter);
    connection.stream?.getTracks().forEach(track => track.stop());
    sendEvent(connection, 'session.close');
    connection.peer?.close();
    connection.audioContext?.close().catch(() => {});
    if (audio.current) audio.current.srcObject = null;
    orb.current?.style.setProperty('--voice-level', '0');
    closeOnServer(connection.id);
  }, [closeOnServer]);

  useEffect(() => {
    const controller = new AbortController();
    authFetch(`${API}/config`, { signal: controller.signal })
      .then(readJson)
      .then((data) => {
        if (controller.signal.aborted) return;
        setConfig(data);
        setVoice(data.defaultVoice);
      })
      .catch((error) => {
        if (!controller.signal.aborted) setError(error.message);
      });
    return () => controller.abort();
  }, [authFetch]);

  useEffect(() => {
    if (!dialogRef.current.open) dialogRef.current.showModal();
    return dispose;
  }, [dispose]);

  useEffect(() => {
    if (chatId.current !== activeSessionId) onDismiss();
  }, [activeSessionId, onDismiss]);

  function finish(message, failed = false) {
    dispose();
    setStatus(failed ? 'failed' : 'ended');
    setError(message);
    setDelegation(null);
    setBriefing(false);
  }

  const start = async () => {
    if (call.current || !config?.available) return;
    if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) {
      finish('Voice needs a supported browser on HTTPS or localhost.', true);
      return;
    }
    const connection = { abort: new AbortController(), audioInputs: [] };
    const { signal } = connection.abort;
    call.current = connection;
    setStatus('connecting');
    setError('');
    setMuted(false);
    setCaptions({ user: '', assistant: '' });
    try {
      if (window.AudioContext && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        connection.audioContext = new AudioContext();
        connection.audioContext.resume().catch(() => {});
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (signal.aborted) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      connection.stream = stream;
      monitorAudio(connection, stream);
      if (connection.audioContext) connection.meter = setInterval(() => {
        let peak = 0;
        for (const { analyzer, values } of connection.audioInputs) {
          analyzer.getByteTimeDomainData(values);
          const sum = values.reduce((total, sample) => total + ((sample - 128) / 128) ** 2, 0);
          peak = Math.max(peak, Math.sqrt(sum / values.length));
        }
        orb.current?.style.setProperty('--voice-level', Math.min(1, peak * 4).toFixed(2));
      }, 70);

      const peer = new RTCPeerConnection();
      connection.peer = peer;
      stream.getAudioTracks().forEach(track => peer.addTrack(track, stream));
      peer.ontrack = ({ track, streams }) => {
        if (signal.aborted) return;
        const remote = streams[0] || new MediaStream([track]);
        audio.current.srcObject = remote;
        monitorAudio(connection, remote);
        audio.current.play().catch(() => setError('Select the speaker control to enable audio playback.'));
      };
      peer.onconnectionstatechange = () => {
        if (!signal.aborted && peer.connectionState === 'failed') finish('Voice connection was interrupted.', true);
      };
      const events = peer.createDataChannel('oai-events');
      connection.events = events;
      events.onclose = () => {
        if (!signal.aborted) finish('Voice connection was interrupted.', true);
      };
      events.onmessage = ({ data }) => {
        if (signal.aborted) return;
        let event;
        try { event = JSON.parse(data); } catch { return; }
        if (event.type === 'session.started') {
          clearTimeout(connection.timer);
          connection.timer = setTimeout(() => finish('This call reached its time limit.'),
            Math.max(1, connection.expiresAt - Date.now()));
          setStatus('connected');
        } else if (event.type === 'session.closed') {
          finish('');
        } else if (event.type === 'session.input_transcript.delta' || event.type === 'session.output_transcript.delta') {
          if (typeof event.delta !== 'string') return;
          const speaker = event.type === 'session.input_transcript.delta' ? 'user' : 'assistant';
          setCaptions(previous => ({ ...previous, [speaker]: (previous[speaker] + event.delta).slice(-900) }));
        } else if (event.type === 'session.delegation.created' && event.delegation?.target === 'client') {
          const id = event.delegation.id;
          if (typeof id === 'string' && /^[\w-]{1,128}$/.test(id)) setDelegation(id);
        }
      };

      await peer.setLocalDescription(await peer.createOffer());
      await waitForIce(peer, signal);
      connection.timer = setTimeout(() => finish('Voice connection timed out.', true), 20000);
      const response = await authFetch(`${API}/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sdp: peer.localDescription.sdp, voice }),
        signal,
      }).then(readJson);
      if (signal.aborted) {
        closeOnServer(response.id);
        return;
      }
      connection.id = response.id;
      connection.expiresAt = response.expiresAt;
      await peer.setRemoteDescription({ type: 'answer', sdp: response.sdp });
    } catch (error) {
      if (!signal.aborted) {
        finish(error.name === 'NotAllowedError' ? 'Microphone access was denied.' : error.message, true);
      }
    }
  };

  const confirmBriefing = async () => {
    const connection = call.current;
    if (!connection?.id || !delegation || connection.pendingBriefing || busy) return;
    const id = delegation;
    connection.pendingBriefing = true;
    setBriefing(true);
    setError('');
    try {
      const result = await authFetch(`${API}/sessions/${connection.id}/briefing`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ delegationId: id }),
        signal: connection.abort.signal,
      }).then(readJson);
      if (call.current !== connection) return;
      const saved = saveVoiceBriefing(chatId.current, `${connection.id}-${id}`, result);
      const metrics = result.table.rows.map(([, label, value]) => `${label}: ${value}.`);
      const delivered = sendEvent(connection, 'session.commentary.append', {
        delegation_id: id,
        content: [result.answer, ...metrics, saved ? 'The report is also in chat.' : ''].join(' ').trim(),
      });
      setDelegation(current => current === id ? null : current);
      if (!delivered) setError(saved ? 'Voice playback was interrupted. The briefing is in chat.' : 'The briefing could not be delivered.');
      else if (!saved) setError('Chat was busy, so the briefing could not be saved.');
    } catch (error) {
      if (call.current === connection) setError(error.message);
    } finally {
      connection.pendingBriefing = false;
      if (call.current === connection) setBriefing(false);
    }
  };

  const toggleMic = () => {
    const connection = call.current;
    if (!connection) return;
    connection.stream?.getAudioTracks().forEach(track => { track.enabled = muted; });
    sendEvent(connection, muted ? 'session.input_audio.unmute' : 'session.input_audio.mute');
    setMuted(!muted);
  };
  const toggleSpeaker = () => {
    audio.current.muted = !quiet;
    if (quiet || error.startsWith('Select the speaker')) {
      audio.current.muted = false;
      setQuiet(false);
      setError('');
      audio.current.play().catch(() => setError('Audio playback is unavailable.'));
    } else setQuiet(true);
  };

  const connected = status === 'connected';
  const started = connected || status === 'connecting';
  const subtitle = connected ? (muted ? 'Microphone muted' : 'Connected') : {
    idle: 'Ready to connect', connecting: 'Connecting…', ended: 'Call ended', failed: 'Connection unavailable',
  }[status];

  return createPortal(
    <dialog ref={dialogRef} className={`remi-voice ${expanded ? 'remi-voice-expanded' : ''}`}
      aria-labelledby="remi-voice-title" onCancel={(event) => { event.preventDefault(); onDismiss(); }}
      onKeyDown={(event) => { if (event.key === 'Escape') event.stopPropagation(); }}>
      <header className="remi-voice-header">
        <h2 id="remi-voice-title">{profile.displayName} voice</h2>
        <button type="button" onClick={() => setExpanded(!expanded)} aria-label={expanded ? 'Restore voice panel' : 'Expand voice panel'}>
          {expanded ? <Minimize2 /> : <Maximize2 />}
        </button>
        <button type="button" onClick={onDismiss} aria-label="Close voice mode"><X /></button>
      </header>
      <div className="remi-voice-orb" ref={orb} aria-hidden="true"><AudioLines /></div>
      <p className="remi-voice-status" role="status">{!config && !error ? 'Checking voice availability…' : subtitle}</p>
      {config && !config.available && <p className="remi-voice-notice">Voice is unavailable on this server. You can continue in chat.</p>}
      {error && <p className="remi-voice-notice" role="alert">{error}</p>}
      <audio ref={audio} playsInline />
      {config?.available && !started && (
        <div className="remi-voice-setup">
          <p>Your microphone audio and any confirmed briefing are processed by OpenAI. Remi saves confirmed briefings to this chat.</p>
          <label>Voice
            <select value={voice} onChange={(event) => setVoice(event.target.value)}>
              {config.voices.map(value => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
          <button type="button" className="remi-voice-primary" onClick={start}><Mic /> Start voice</button>
        </div>
      )}
      {(captions.user || captions.assistant) && (
        <div className="remi-voice-captions" aria-label="Live captions">
          {captions.user && <p><strong>You</strong> {captions.user}</p>}
          {captions.assistant && <p><strong>{profile.displayName}</strong> {captions.assistant}</p>}
        </div>
      )}
      {connected && delegation && (
        <div className="remi-voice-delegation">
          <p>Run a read-only portfolio briefing or continue in chat for another request.</p>
          <button type="button" className="remi-voice-primary" disabled={briefing || busy} onClick={confirmBriefing}>
            {briefing ? 'Running briefing…' : 'Run briefing'}
          </button>
          <button type="button" onClick={onDismiss}>Continue in chat</button>
        </div>
      )}
      {started && (
        <div className="remi-voice-controls">
          <button type="button" disabled={!connected} onClick={toggleMic} aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}>
            {muted ? <MicOff /> : <Mic />}
          </button>
          <button type="button" disabled={!connected} onClick={toggleSpeaker} aria-label={quiet ? 'Enable speaker' : 'Speaker control'}>
            {quiet ? <VolumeX /> : <Volume2 />}
          </button>
          <button type="button" className="remi-voice-end" onClick={() => finish('')} aria-label="End voice call"><PhoneOff /></button>
        </div>
      )}
    </dialog>,
    document.body,
  );
}

export default function RemiVoiceButton({ className = '' }) {
  const [open, setOpen] = useState(false);
  const dismiss = useCallback(() => setOpen(false), []);
  return (
    <>
      <button type="button" className={`remi-voice-launch ${className}`} onClick={() => setOpen(true)} aria-label="Open voice mode" title="Voice mode">
        <AudioLines />
      </button>
      {open && <RemiVoiceDialog onDismiss={dismiss} />}
    </>
  );
}
