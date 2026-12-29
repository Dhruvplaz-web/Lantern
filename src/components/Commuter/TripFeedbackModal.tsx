/**
 * "How did this trip feel?" after a trip (shown after "I've arrived" and when navigation ends).
 *
 * One tap (felt safe / OK / felt uneasy), optional tags and note. Sent anonymously with the
 * hour, travel mode and the route's predicted safety score, so Lantern can check its scores
 * against how trips actually felt. No name, account or location is sent.
 */
import React, { useEffect, useState } from 'react';
import { X, CheckCircle2, MapPin, Loader2, Lightbulb } from 'lucide-react';
import { apiUrl } from '../../config/apiBase';
import { auth } from '../../config/firebase';
import { useSafetyText } from '../../i18n/safetyText';
import type { RouteOption, TravelProfile } from '../../types/routing';
import { LightingObservationCard } from './LightingObservationCard';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onOpenHazardReport: () => void;
  routeType?: 'safe' | 'balanced' | 'fastest' | 'alternative';
  routeName?: string;
  destinationName?: string;
  travelProfile?: TravelProfile;
  predictedScore?: number | null;
  engine?: RouteOption['engineSource'];
  /** When the trip happened (defaults to now). */
  tripTime?: Date;
  /** Optional coordinates passed only to the separate opt-in lighting logger. */
  coordinates?: [number, number] | null;
}

const TAGS = ['lit', 'shops', 'police', 'dark', 'isolated', 'dogs'] as const;
const CHOICES = [
  { rating: 5, emoji: '😊', key: 'fbSafe' as const, color: '#10b981' },
  { rating: 3, emoji: '😐', key: 'fbOk' as const, color: '#f59e0b' },
  { rating: 1, emoji: '😟', key: 'fbUneasy' as const, color: '#ef4444' },
];

export const TripFeedbackModal: React.FC<Props> = ({
  isOpen, onClose, onOpenHazardReport, routeType, destinationName = '', travelProfile, predictedScore, engine, tripTime, coordinates = null,
}) => {
  const t = useSafetyText();
  // No preselected answer: a default would bias every answer towards "safe".
  const [rating, setRating] = useState(0);
  const [tags, setTags] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [showLightingLogger, setShowLightingLogger] = useState(false);

  const getFirebaseIdToken = async (): Promise<string | null> => {
    try {
      return auth?.currentUser ? await auth.currentUser.getIdToken() : null;
    } catch {
      return null;
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setRating(0);
    setTags([]);
    setComment('');
    setStatus('idle');
    setError(null);
    setShowLightingLogger(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const send = async () => {
    if (rating < 1 || status === 'sending') return;
    const url = apiUrl('/api/feedback');
    if (!url) {
      setError(t.fbErrServer);
      return;
    }
    setStatus('sending');
    setError(null);
    try {
      const when = tripTime ?? new Date();
      const hourIst = new Date(when.getTime() + 5.5 * 3600000).getUTCHours();
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          route_type: routeType ?? null,
          rating,
          tags,
          comment: comment.trim() || null,
          hour: hourIst,
          travel_mode: travelProfile ?? null,
          predicted_score: typeof predictedScore === 'number' && Number.isFinite(predictedScore) ? Math.round(predictedScore) : null,
          engine: engine ?? null,
        }),
      });
      if (!res.ok) {
        setError(res.status === 429 ? t.fbErrRate : t.fbErrServer);
        setStatus('idle');
        return;
      }
      setStatus('sent');
      setTimeout(onClose, 2200);
    } catch {
      setError(t.fbErrOffline);
      setStatus('idle');
    }
  };

  const toggle = (id: string) => setTags(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="feedback-title" data-testid="trip-feedback"
      onClick={e => e.target === e.currentTarget && onClose()}
      style={{ position: 'fixed', inset: 0, zIndex: 9998, backgroundColor: 'rgba(5,7,10,0.82)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
      <div style={{ width: '100%', maxWidth: '440px', backgroundColor: 'var(--surface-elevated, #16181f)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '16px', padding: '18px', color: 'var(--text-primary)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px' }}>
          <div>
            <h2 id="feedback-title" style={{ margin: 0, fontSize: '18px', fontWeight: 800 }}>{t.fbTitle}</h2>
            <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.45 }}>{t.fbSubtitle(destinationName)}</p>
          </div>
          <button type="button" onClick={onClose} aria-label={t.fbNotNow} className="btn-civic" style={{ padding: '6px' }}><X size={16} /></button>
        </div>

        {status === 'sent' ? (
          <div role="status" style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '24px 4px', fontSize: '14px', fontWeight: 700, color: '#6ee7b7' }}>
            <CheckCircle2 size={20} /> {t.fbThanks}
          </div>
        ) : (
          <>
            <div role="radiogroup" aria-label={t.fbTitle} style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', margin: '16px 0' }}>
              {CHOICES.map(c => (
                <button key={c.rating} type="button" role="radio" aria-checked={rating === c.rating} onClick={() => setRating(c.rating)}
                  data-testid={`feedback-${c.key}`}
                  style={{ padding: '12px 6px', borderRadius: '12px', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px',
                    border: `2px solid ${rating === c.rating ? c.color : 'rgba(255,255,255,0.12)'}`, backgroundColor: rating === c.rating ? `${c.color}22` : 'transparent',
                    color: 'var(--text-primary)', fontSize: '13px', fontWeight: 700 }}>
                  <span style={{ fontSize: '26px' }} aria-hidden>{c.emoji}</span>
                  {t[c.key]}
                </button>
              ))}
            </div>

            <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', marginBottom: '6px' }}>{t.fbTagsTitle}</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '10px' }}>
              {TAGS.map(id => (
                <button key={id} type="button" aria-pressed={tags.includes(id)} onClick={() => toggle(id)}
                  style={{ padding: '5px 10px', borderRadius: '999px', fontSize: '12px', cursor: 'pointer',
                    border: `1px solid ${tags.includes(id) ? 'var(--accent-amber, #f59e0b)' : 'rgba(255,255,255,0.15)'}`,
                    backgroundColor: tags.includes(id) ? 'rgba(245,158,11,0.18)' : 'transparent', color: 'var(--text-secondary)' }}>
                  {t.fbTags[id]}
                </button>
              ))}
            </div>
            <textarea value={comment} maxLength={500} onChange={e => setComment(e.target.value)} placeholder={t.fbComment} rows={2}
              style={{ width: '100%', boxSizing: 'border-box', padding: '8px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.12)', backgroundColor: 'transparent', color: 'var(--text-primary)', fontSize: '12px', resize: 'vertical' }} />

            {error && <div role="alert" style={{ fontSize: '12px', color: '#fecaca', marginTop: '8px' }}>{error}</div>}

            <button type="button" onClick={send} disabled={rating < 1 || status === 'sending'} className="btn-civic btn-primary-amber"
              style={{ width: '100%', marginTop: '12px', padding: '12px', justifyContent: 'center', fontWeight: 800, opacity: rating < 1 ? 0.5 : 1 }}>
              {status === 'sending' ? <><Loader2 size={15} className="spin" /> {t.fbSending}</> : rating < 1 ? t.fbChoose : t.fbSend}
            </button>
            {(tags.includes('dark') || tags.includes('isolated') || rating === 1) && (
              <button type="button" onClick={() => { onClose(); onOpenHazardReport(); }} className="btn-civic"
                style={{ width: '100%', marginTop: '8px', padding: '10px', justifyContent: 'center', fontSize: '12px' }}>
                <MapPin size={14} /> {t.fbReportDark}
              </button>
            )}
            <button
              type="button"
              data-testid="toggle-lighting-logger-btn"
              onClick={() => setShowLightingLogger(v => !v)}
              aria-expanded={showLightingLogger}
              className="btn-civic"
              style={{ width: '100%', marginTop: '8px', padding: '10px', justifyContent: 'center', fontSize: '12px' }}
            >
              <Lightbulb size={14} aria-hidden="true" />
              <span>{showLightingLogger ? 'Hide street-lighting logger' : 'Log street lighting here (optional, sign-in)'}</span>
            </button>
            {showLightingLogger && (
              <LightingObservationCard coordinates={coordinates} getIdToken={getFirebaseIdToken} />
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default TripFeedbackModal;
