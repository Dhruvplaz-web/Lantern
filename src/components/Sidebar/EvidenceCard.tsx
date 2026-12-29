import React, { useState } from 'react';
import { ShieldCheck, ChevronDown, ChevronUp, Info } from 'lucide-react';
import type { RouteOption } from '../../types/routing';
import type { WalkCheckResult } from '../../services/walkCheckService';

interface Props {
  route: RouteOption;
  walkCheck?: WalkCheckResult | null;
}

const barRow = (
  label: string,
  valueLabel: string,
  pct: number | null,
  color: string,
  testId: string
) => (
  <div data-testid={testId} style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '10px', gap: '8px' }}>
      <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>{label}</span>
      <span style={{ color: pct === null ? 'var(--text-muted)' : 'var(--text-primary)', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
        {valueLabel}
      </span>
    </div>
    <div style={{ height: '5px', borderRadius: '999px', backgroundColor: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
      {pct !== null && (
        <div
          style={{
            height: '100%',
            width: `${Math.max(2, Math.min(100, pct))}%`,
            borderRadius: '999px',
            backgroundColor: color,
          }}
        />
      )}
    </div>
  </div>
);

/**
 * 3-bar Corridor Evidence Card (D5) + Anti-Redlining / Fairness Drawer (D3).
 * Turns "Safety unknown" into transparent, inspectable proof of what IS and IS NOT measured.
 * Pure read-only view — never modifies route selection, scores, or SOS behavior.
 */
export const EvidenceCard: React.FC<Props> = ({ route, walkCheck }) => {
  const [fairnessOpen, setFairnessOpen] = useState(false);

  const helpPct =
    typeof route.helpNearbySummary?.emergencyPct === 'number'
      ? Math.round(route.helpNearbySummary.emergencyPct)
      : Number.isFinite(route.factors?.emergency) && route.factors.emergency > 0
        ? Math.round(route.factors.emergency * 100)
        : null;

  const litPct =
    typeof route.litCoveragePct === 'number' && Number.isFinite(route.litCoveragePct)
      ? Math.max(0, Math.min(100, Math.round(route.litCoveragePct)))
      : null;

  const walkPct =
    route.travelProfile === 'pedestrian' && walkCheck?.available
      ? Math.max(0, Math.min(100, Math.round(100 - walkCheck.flaggedPct)))
      : null;

  const walkValue =
    route.travelProfile !== 'pedestrian'
      ? 'Vehicle mode'
      : walkCheck?.available
        ? walkCheck.flaggedLengthM > 0
          ? `${walkCheck.flaggedLengthM} m flagged`
          : '0 m flagged'
        : 'Checking… / offline';

  return (
    <div
      data-testid={`evidence-card-${route.id}`}
      style={{
        marginTop: '8px',
        padding: '10px',
        borderRadius: '8px',
        backgroundColor: 'rgba(15, 23, 42, 0.5)',
        border: '1px solid rgba(255, 255, 255, 0.08)',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
        <span style={{ fontSize: '10px', fontWeight: 800, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--text-primary)', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
          <ShieldCheck size={12} color="var(--haven-blue)" aria-hidden="true" />
          Corridor Evidence
        </span>
        <span style={{ fontSize: '9px', color: 'var(--text-muted)' }}>Measured data only</span>
      </div>

      {barRow(
        'Help access (≤500 m)',
        helpPct !== null ? `${helpPct}% of route` : 'Not measured',
        helpPct,
        '#38bdf8',
        `evidence-help-${route.id}`
      )}

      {barRow(
        'OSM walkability check',
        walkValue,
        walkPct,
        walkCheck && walkCheck.flaggedLengthM > 0 ? '#f59e0b' : '#10b981',
        `evidence-walk-${route.id}`
      )}

      {barRow(
        'Mapped lighting data',
        litPct !== null ? `${litPct}% known${litPct < 50 ? ' (unrated)' : ''}` : 'Not measured',
        litPct,
        litPct !== null && litPct >= 50 ? '#10b981' : '#f59e0b',
        `evidence-lit-${route.id}`
      )}

      <button
        type="button"
        data-testid={`fairness-toggle-${route.id}`}
        onClick={e => {
          e.stopPropagation();
          setFairnessOpen(v => !v);
        }}
        aria-expanded={fairnessOpen}
        style={{
          marginTop: '2px',
          background: 'transparent',
          border: 'none',
          borderTop: '1px solid rgba(255,255,255,0.06)',
          padding: '6px 0 0',
          color: 'var(--text-secondary)',
          fontSize: '10px',
          fontWeight: 700,
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          width: '100%',
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
          <Info size={11} aria-hidden="true" />
          What Surakshit Path uses &amp; never uses
        </span>
        {fairnessOpen ? <ChevronUp size={12} aria-hidden="true" /> : <ChevronDown size={12} aria-hidden="true" />}
      </button>

      {fairnessOpen && (
        <div
          data-testid={`fairness-drawer-${route.id}`}
          style={{
            fontSize: '10px',
            lineHeight: 1.45,
            color: 'var(--text-muted)',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
          }}
        >
          <div>
            <strong style={{ color: '#a7f3d0' }}>Used:</strong> OSM street-light tags, mapped opening hours, police &amp; hospital distance, OSM no-walk bans, live NDMA SACHET alerts.
          </div>
          <div>
            <strong style={{ color: '#fecaca' }}>Never used (anti-redlining):</strong> subjective &ldquo;sketchy&rdquo; votes, neighbourhood names, income/demographics, satellite light proxies, or unapproved reports.
          </div>
          {route.dataSourceLabel && (
            <div style={{ marginTop: '2px', paddingTop: '4px', borderTop: '1px solid rgba(255,255,255,0.06)', color: 'var(--text-secondary)' }}>
              <strong style={{ color: 'var(--text-primary)' }}>Route source:</strong> {route.dataSourceLabel}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default EvidenceCard;
