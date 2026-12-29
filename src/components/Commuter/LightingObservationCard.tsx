import React, { useState } from 'react';
import { Lightbulb, CheckCircle2, Loader2 } from 'lucide-react';
import { submitLightingObservation, type LightingStatus } from '../../services/lightingObservationService';

interface Props {
  coordinates: [number, number] | null;
  getIdToken: () => Promise<string | null>;
}

const OPTIONS: Array<{ id: LightingStatus; label: string; color: string }> = [
  { id: 'lit', label: 'Lit', color: '#10b981' },
  { id: 'dim', label: 'Dim', color: '#f59e0b' },
  { id: 'dark', label: 'Dark', color: '#ef4444' },
  { id: 'broken_lamp', label: 'Broken lamp', color: '#f97316' },
];

/**
 * Opt-in street-lighting logger (C1).
 * Submissions require a signed-in account and are ALWAYS stored as `pending` review.
 */
export const LightingObservationCard: React.FC<Props> = ({ coordinates, getIdToken }) => {
  const [selected, setSelected] = useState<LightingStatus | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const handleSubmit = async () => {
    if (!selected || !coordinates || busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await submitLightingObservation(
        { lat: coordinates[0], lon: coordinates[1], status: selected, note },
        token
      );
      setFeedback({ ok: res.ok, text: res.message });
      if (res.ok) {
        setNote('');
        setSelected(null);
      }
    } finally {
      setBusy(false);
    }
  };

  if (!coordinates) {
    return (
      <div style={{ fontSize: '11px', color: 'var(--text-muted)', padding: '8px 0' }}>
        Enable location or pick a point first to log street lighting here.
      </div>
    );
  }

  return (
    <div
      data-testid="lighting-observation-card"
      style={{
        marginTop: '10px',
        padding: '12px',
        borderRadius: '10px',
        border: '1px solid rgba(255,255,255,0.1)',
        backgroundColor: 'rgba(15, 23, 42, 0.5)',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 700 }}>
        <Lightbulb size={14} color="var(--accent-amber, #f59e0b)" aria-hidden="true" />
        <span>Log street lighting at this point</span>
      </div>
      <div style={{ fontSize: '10px', color: 'var(--text-muted)', lineHeight: 1.35 }}>
        Stored as pending review with date and coordinates. Never changes route ratings until approved.
      </div>
      <div role="radiogroup" aria-label="Street lighting condition" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '6px' }}>
        {OPTIONS.map(opt => (
          <button
            key={opt.id}
            type="button"
            role="radio"
            aria-checked={selected === opt.id}
            onClick={() => setSelected(opt.id)}
            style={{
              minHeight: '44px',
              borderRadius: '8px',
              border: `1.5px solid ${selected === opt.id ? opt.color : 'rgba(255,255,255,0.14)'}`,
              backgroundColor: selected === opt.id ? `${opt.color}22` : 'transparent',
              color: 'var(--text-primary)',
              fontSize: '12px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {opt.label}
          </button>
        ))}
      </div>
      <input
        type="text"
        value={note}
        maxLength={240}
        onChange={e => setNote(e.target.value)}
        placeholder="Optional note (e.g. 2 poles out near bus stop)"
        aria-label="Optional lighting note"
        style={{
          padding: '8px',
          borderRadius: '8px',
          border: '1px solid rgba(255,255,255,0.12)',
          backgroundColor: 'transparent',
          color: 'var(--text-primary)',
          fontSize: '12px',
        }}
      />
      {feedback && (
        <div
          role="status"
          style={{
            fontSize: '11px',
            color: feedback.ok ? '#6ee7b7' : '#fecaca',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
          }}
        >
          {feedback.ok && <CheckCircle2 size={14} aria-hidden="true" />}
          <span>{feedback.text}</span>
        </div>
      )}
      <button
        type="button"
        onClick={handleSubmit}
        disabled={!selected || busy}
        className="btn-civic"
        style={{
          minHeight: '40px',
          justifyContent: 'center',
          fontWeight: 700,
          fontSize: '12px',
          opacity: !selected ? 0.5 : 1,
        }}
      >
        {busy ? <Loader2 size={14} className="spin" /> : 'Submit lighting observation'}
      </button>
    </div>
  );
};

export default LightingObservationCard;
