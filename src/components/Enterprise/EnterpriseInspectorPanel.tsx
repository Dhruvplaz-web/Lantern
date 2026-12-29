import React, { useState, useEffect } from 'react';
import { AlertTriangle, Phone, MapPin, Lock, ExternalLink, Car, Info } from 'lucide-react';
import { ShiftEmployeeRecord, formatDisplayValue } from './enterpriseCsv';

interface Props {
  selectedEmp: ShiftEmployeeRecord | null;
  onCenterMap: (emp: ShiftEmployeeRecord) => void;
}

export const EnterpriseInspectorPanel: React.FC<Props> = ({ selectedEmp, onCenterMap }) => {
  const [inlineNotice, setInlineNotice] = useState<string | null>(null);

  useEffect(() => {
    setInlineNotice(null);
  }, [selectedEmp?.id]);

  if (!selectedEmp) {
    return (
      <div
        style={{
          backgroundColor: 'var(--surface-elevated, #16181f)',
          borderRadius: '12px',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          padding: '32px 16px',
          textAlign: 'center',
          color: 'var(--text-muted)'
        }}
      >
        <Car size={32} style={{ margin: '0 auto 8px', opacity: 0.4 }} />
        <div style={{ fontSize: '13px', fontWeight: 700 }}>Select a row from the roster to inspect trip details</div>
      </div>
    );
  }

  const hasPhone = Boolean(selectedEmp.driverPhone && selectedEmp.driverPhone.trim());

  return (
    <div
      style={{
        backgroundColor: 'var(--surface-elevated, #16181f)',
        borderRadius: '12px',
        border: `1px solid ${selectedEmp.status === 'deviation_alert' ? 'rgba(239, 68, 68, 0.35)' : 'rgba(255, 255, 255, 0.08)'}`,
        padding: '14px',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
        minWidth: 0
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '8px' }}>
        <div>
          <span style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: 700 }}>
            {selectedEmp.isDemo ? 'SAMPLE DEMO TRIP DETAILS' : 'CSV TRIP DETAILS'}
          </span>
          <h3 style={{ margin: '2px 0 0', fontSize: '16px', fontWeight: 800, color: 'var(--text-primary)' }}>
            {selectedEmp.employeeName}
          </h3>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
            {selectedEmp.id} · {formatDisplayValue(selectedEmp.department)}
          </div>
        </div>

        {selectedEmp.status === 'deviation_alert' && (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              backgroundColor: 'rgba(239, 68, 68, 0.18)',
              color: '#ef4444',
              padding: '3px 8px',
              borderRadius: '6px',
              fontSize: '10px',
              fontWeight: 800,
              border: '1px solid rgba(239, 68, 68, 0.35)'
            }}
          >
            <AlertTriangle size={12} />
            FLAGGED DEVIATION
          </span>
        )}
      </div>

      {/* Cab & Driver Details */}
      <div style={{ backgroundColor: 'rgba(255, 255, 255, 0.03)', padding: '12px', borderRadius: '8px', border: '1px solid rgba(255, 255, 255, 0.06)' }}>
        <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: 700, marginBottom: '6px' }}>ASSIGNED VEHICLE &amp; DRIVER</div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          <div>
            <div style={{ fontSize: '14px', fontWeight: 800, fontFamily: 'monospace', color: '#93c5fd' }}>
              {selectedEmp.cabNumber}
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
              {formatDisplayValue(selectedEmp.driverName)} ({formatDisplayValue(selectedEmp.vendorName)})
            </div>
          </div>

          {hasPhone ? (
            <a
              href={`tel:${selectedEmp.driverPhone}`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 10px',
                borderRadius: '6px',
                backgroundColor: 'rgba(16, 185, 129, 0.15)',
                color: 'var(--safe-emerald)',
                textDecoration: 'none',
                fontSize: '11px',
                fontWeight: 700,
                border: '1px solid rgba(16, 185, 129, 0.3)'
              }}
            >
              <Phone size={12} />
              <span>Call {selectedEmp.driverPhone}</span>
            </a>
          ) : (
            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Phone: Not provided</span>
          )}
        </div>
      </div>

      {/* Metrics Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '8px' }}>
        <div style={{ backgroundColor: 'rgba(255, 255, 255, 0.03)', padding: '10px', borderRadius: '8px', border: '1px solid rgba(255, 255, 255, 0.06)' }}>
          <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>CROSS-TRACK DEVIATION</div>
          <div
            style={{
              fontSize: '15px',
              fontWeight: 800,
              fontFamily: 'monospace',
              marginTop: '2px',
              color:
                selectedEmp.crossTrackMeters === null
                  ? 'var(--text-muted)'
                  : selectedEmp.crossTrackMeters > 50
                    ? '#ef4444'
                    : 'var(--safe-emerald)'
            }}
          >
            {selectedEmp.crossTrackMeters === null ? 'Not provided' : `${selectedEmp.crossTrackMeters} meters`}
          </div>
          <div style={{ fontSize: '9px', color: 'var(--text-muted)', marginTop: '2px' }}>
            {selectedEmp.lastPing}
          </div>
        </div>

        <div style={{ backgroundColor: 'rgba(255, 255, 255, 0.03)', padding: '10px', borderRadius: '8px', border: '1px solid rgba(255, 255, 255, 0.06)' }}>
          <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>ESCORT FLAG (ROSTER)</div>
          <div
            style={{
              fontSize: '15px',
              fontWeight: 800,
              marginTop: '2px',
              color:
                selectedEmp.escortVerified === null
                  ? 'var(--text-muted)'
                  : selectedEmp.escortVerified
                    ? 'var(--safe-emerald)'
                    : '#f59e0b'
            }}
          >
            {selectedEmp.escortVerified === null ? 'Not provided' : selectedEmp.escortVerified ? 'RECORDED' : 'UNCONFIRMED'}
          </div>
          <div style={{ fontSize: '9px', color: 'var(--text-muted)', marginTop: '2px' }}>
            From sample or uploaded CSV
          </div>
        </div>
      </div>

      {/* Route Addresses */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '11px' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
          <MapPin size={14} color="#60a5fa" style={{ marginTop: '2px', flexShrink: 0 }} />
          <div>
            <div style={{ fontSize: '9px', color: 'var(--text-muted)', fontWeight: 700 }}>PICKUP FACILITY</div>
            <div style={{ color: 'var(--text-primary)' }}>{formatDisplayValue(selectedEmp.pickupAddress)}</div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
          <MapPin size={14} color="var(--safe-emerald)" style={{ marginTop: '2px', flexShrink: 0 }} />
          <div>
            <div style={{ fontSize: '9px', color: 'var(--text-muted)', fontWeight: 700 }}>DESTINATION</div>
            <div style={{ color: 'var(--text-primary)' }}>{formatDisplayValue(selectedEmp.dropAddress)}</div>
          </div>
        </div>
      </div>

      {/* Trip Summary Note */}
      <div
        style={{
          backgroundColor: 'rgba(245, 158, 11, 0.08)',
          padding: '10px 12px',
          borderRadius: '8px',
          border: '1px solid rgba(245, 158, 11, 0.3)',
          display: 'flex',
          flexDirection: 'column',
          gap: '4px'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', fontWeight: 800, color: '#fbbf24' }}>
          <Lock size={13} />
          <span>Trip Summary Record (Demo / Operational)</span>
        </div>
        <div style={{ fontSize: '10px', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
          Exports summarize rows loaded in this session and are not a legal certificate.
        </div>
      </div>

      {/* Honest Inline Status & Action Buttons */}
      {inlineNotice && (
        <div
          role="status"
          style={{
            padding: '8px 10px',
            borderRadius: '6px',
            backgroundColor: 'rgba(59, 130, 246, 0.12)',
            border: '1px solid rgba(59, 130, 246, 0.35)',
            fontSize: '11px',
            color: '#bfdbfe',
            display: 'flex',
            alignItems: 'flex-start',
            gap: '6px'
          }}
        >
          <Info size={14} style={{ flexShrink: 0, marginTop: '1px' }} />
          <span>{inlineNotice}</span>
        </div>
      )}

      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={() =>
            setInlineNotice(
              'No live control-room dispatch endpoint is connected in this view — nothing was sent. Use Call Driver above or dial 112 in an emergency.'
            )
          }
          style={{
            flex: '1 1 140px',
            padding: '8px',
            borderRadius: '6px',
            backgroundColor: 'rgba(239, 68, 68, 0.15)',
            color: '#fca5a5',
            border: '1px solid rgba(239, 68, 68, 0.35)',
            fontSize: '11px',
            fontWeight: 700,
            cursor: 'pointer'
          }}
        >
          Safety Protocol Status
        </button>

        <button
          type="button"
          onClick={() => {
            if (selectedEmp.coordinates) {
              onCenterMap(selectedEmp);
              setInlineNotice(
                `Centered fleet map on ${selectedEmp.cabNumber} (${selectedEmp.coordinates[0].toFixed(4)}, ${selectedEmp.coordinates[1].toFixed(4)}).`
              );
            } else {
              setInlineNotice('Coordinates are Not provided for this row — cannot center map.');
            }
          }}
          style={{
            flex: '1 1 140px',
            padding: '8px',
            borderRadius: '6px',
            backgroundColor: 'rgba(255, 255, 255, 0.06)',
            color: 'var(--text-primary)',
            border: '1px solid rgba(255, 255, 255, 0.12)',
            fontSize: '11px',
            fontWeight: 700,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '4px'
          }}
        >
          <ExternalLink size={12} />
          <span>Center on Map</span>
        </button>
      </div>
    </div>
  );
};
