import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square, Download, Trash2 } from 'lucide-react';
import {
  EvidenceClipRecord,
  MAX_EVIDENCE_CLIP_SECONDS,
  deleteEvidenceClip,
  isEvidenceRecordingSupported,
  listEvidenceClips,
  saveEvidenceClip,
  selectAudioMimeType,
} from '../../services/evidenceClipService';

interface EvidenceClipCardProps {
  coordinates: [number, number] | null;
}

/**
 * Pilot-flagged, user-started, strictly local audio clip recorder.
 * Never auto-records and never uploads clips to any server.
 */
export const EvidenceClipCard: React.FC<EvidenceClipCardProps> = ({ coordinates }) => {
  const supported = isEvidenceRecordingSupported();
  const [clips, setClips] = useState<EvidenceClipRecord[]>([]);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startTimeRef = useRef(0);
  const elapsedRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    void listEvidenceClips().then(setClips);
  }, []);

  const stopTracks = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop();
        } catch {
          // ignore teardown errors
        }
      }
      stopTracks();
    };
  }, []);

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  const startRecording = async () => {
    setError(null);
    if (!supported) {
      setError('Audio recording is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = selectAudioMimeType((m) => MediaRecorder.isTypeSupported(m));
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      chunksRef.current = [];
      startTimeRef.current = Date.now();
      elapsedRef.current = 0;
      setElapsed(0);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        stopTracks();
        setRecording(false);
        const type = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type });
        chunksRef.current = [];
        if (blob.size === 0) return;

        const record: EvidenceClipRecord = {
          id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          createdAt: startTimeRef.current || Date.now(),
          durationSeconds: Math.min(MAX_EVIDENCE_CLIP_SECONDS, Math.max(1, elapsedRef.current)),
          mimeType: type,
          sizeBytes: blob.size,
          coords: coordinates,
          blob,
        };
        void saveEvidenceClip(record).then((res) => {
          if (res.ok) {
            setClips((prev) => [res.record, ...prev]);
          } else {
            setError(
              res.reason === 'quota_exceeded'
                ? 'Device storage is full — delete an older clip or download this one.'
                : 'Could not save clip in browser storage.'
            );
          }
        });
      };

      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      timerRef.current = setInterval(() => {
        const secs = Math.min(
          MAX_EVIDENCE_CLIP_SECONDS,
          Math.round((Date.now() - startTimeRef.current) / 1000)
        );
        elapsedRef.current = secs;
        setElapsed(secs);
        if (secs >= MAX_EVIDENCE_CLIP_SECONDS) stopRecording();
      }, 500);
    } catch {
      stopTracks();
      setRecording(false);
      setError('Microphone permission denied or unavailable. SOS 112 calling still works normally.');
    }
  };

  const downloadClip = (clip: EvidenceClipRecord) => {
    const ext = clip.mimeType.includes('mp4') ? 'm4a' : clip.mimeType.includes('ogg') ? 'ogg' : 'webm';
    const url = URL.createObjectURL(clip.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lantern-clip-${new Date(clip.createdAt).toISOString().replace(/[:.]/g, '-')}.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const removeClip = async (id: string) => {
    const ok = await deleteEvidenceClip(id);
    if (ok) setClips((prev) => prev.filter((c) => c.id !== id));
  };

  return (
    <div
      data-testid="evidence-clip-card"
      style={{
        marginTop: '12px',
        padding: '12px',
        borderRadius: '12px',
        backgroundColor: 'rgba(15, 23, 42, 0.72)',
        border: '1px solid rgba(148, 163, 184, 0.25)',
      }}
    >
      <div style={{ fontSize: '12px', fontWeight: 800, color: '#f8fafc', display: 'flex', alignItems: 'center', gap: '6px' }}>
        <Mic size={15} color="#38bdf8" /> Local Evidence Clip (Pilot)
      </div>
      <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '4px', lineHeight: 1.4 }}>
        Only starts when you tap Record (max {MAX_EVIDENCE_CLIP_SECONDS} s). Saved on this device only — never uploaded automatically.
      </div>

      {error && (
        <div role="alert" style={{ marginTop: '8px', fontSize: '11px', color: '#fca5a5' }}>
          {error}
        </div>
      )}

      <button
        type="button"
        onClick={recording ? stopRecording : () => void startRecording()}
        disabled={!supported && !recording}
        className="btn-civic"
        style={{
          marginTop: '10px',
          width: '100%',
          minHeight: '44px',
          justifyContent: 'center',
          fontWeight: 800,
          backgroundColor: recording ? 'rgba(220,38,38,0.28)' : 'rgba(56,189,248,0.14)',
          borderColor: recording ? '#ef4444' : 'rgba(56,189,248,0.45)',
          color: '#f8fafc',
        }}
      >
        {recording ? (
          <>
            <Square size={14} /> Stop recording ({elapsed} / {MAX_EVIDENCE_CLIP_SECONDS} s)
          </>
        ) : (
          <>
            <Mic size={14} /> {supported ? `Record audio clip (max ${MAX_EVIDENCE_CLIP_SECONDS} s)` : 'Recording unavailable in this browser'}
          </>
        )}
      </button>

      {clips.length > 0 && (
        <div style={{ marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {clips.map((c) => (
            <div
              key={c.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                fontSize: '11px',
                color: '#cbd5e1',
                padding: '6px 8px',
                borderRadius: '8px',
                backgroundColor: 'rgba(30, 41, 59, 0.7)',
              }}
            >
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {new Date(c.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · {c.durationSeconds}s · {Math.max(1, Math.round(c.sizeBytes / 1024))} KB
              </span>
              <span style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
                <button type="button" aria-label="Download clip" onClick={() => downloadClip(c)} className="btn-civic" style={{ padding: '4px 6px' }}>
                  <Download size={13} />
                </button>
                <button type="button" aria-label="Delete clip" onClick={() => void removeClip(c.id)} className="btn-civic" style={{ padding: '4px 6px' }}>
                  <Trash2 size={13} />
                </button>
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default EvidenceClipCard;
