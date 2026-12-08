import React from 'react';
import { X, Shield, MapPin } from 'lucide-react';

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

export const AboutUsModal: React.FC<Props> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="about-title"
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(5, 7, 10, 0.85)',
        backdropFilter: 'blur(8px)',
        zIndex: 9999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px'
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '740px',
          maxHeight: '88vh',
          backgroundColor: 'var(--surface-card)',
          border: '1px solid var(--border-subtle)',
          borderRadius: '12px',
          boxShadow: '0 24px 48px rgba(0, 0, 0, 0.9)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          animation: 'fadeIn 0.2s ease-out'
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            backgroundColor: 'var(--surface-elevated)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '32px',
                height: '32px',
                borderRadius: '8px',
                backgroundColor: 'rgba(245, 158, 11, 0.15)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--accent-amber)'
              }}
            >
              <Shield size={18} />
            </div>
            <div>
              <h2 id="about-title" style={{ fontSize: '15px', fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>
                About Lantern (सुरक्षितपथ)
              </h2>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                Problem Statement PS-20 · Safe &amp; Smart Communities · UN SDGs 5 &amp; 11
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close About Us"
            className="btn-civic"
            style={{ padding: '6px', borderRadius: '6px', background: 'transparent' }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Content */}
        <div
          style={{
            padding: '20px',
            overflowY: 'auto',
            fontSize: '13px',
            lineHeight: 1.6,
            color: 'var(--text-secondary)',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px'
          }}
        >
          {/* Mission Card */}
          <div
            style={{
              padding: '14px 16px',
              backgroundColor: 'var(--surface-elevated)',
              borderRadius: '8px',
              border: '1px solid var(--border-subtle)'
            }}
          >
            <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '6px' }}>
              Our Founding Mission
            </div>
            <p style={{ margin: 0, fontSize: '12.5px', color: 'var(--text-secondary)' }}>
              Traditional navigation platforms optimize strictly for distance, tolls, or travel speed. For pedestrians and commuters traveling after dusk, this objective function often routes users through deserted alleys, poorly lit shortcuts, and unmonitored underpasses. Lantern re-engineers graph routing by prioritizing <strong>infrastructure visibility, active commercial storefronts, and safe havens</strong>, restoring nocturnal mobility freedom.
            </p>
          </div>

          {/* What Lantern does */}
          <section>
            <h3 style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '8px' }}>
              What Lantern does
            </h3>
            <ul style={{ margin: 0, paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <li><strong>Three routes for every trip:</strong> Fastest, Safest and Balanced. The Safest route never takes more than 1.6× the fastest time.</li>
              <li><strong>Safety depends on when you travel:</strong> after dark, lit roads and places that are open at that hour count most.</li>
              <li><strong>Live sharing with a guardian:</strong> a secret link, no app needed, with an optional &quot;reach by&quot; timer that tells them if you are late.</li>
              <li><strong>SOS that works without internet:</strong> call 112 or text your guardians your location from your phone&apos;s own SMS app.</li>
              <li><strong>Works offline</strong> in areas you have already opened.</li>
              <li><strong>Citizen reports</strong> of dark or unsafe spots, confirmed by several people, go to city staff and affect routes.</li>
            </ul>
          </section>

          {/* Data */}
          <section>
            <h3 style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '8px' }}>
              Where the safety estimate comes from
            </h3>
            <ul style={{ margin: 0, paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <li><strong>OpenStreetMap:</strong> roads, footpaths, mapped lighting and streetlights, shops and their opening hours, police stations, hospitals and transit.</li>
              <li><strong>NASA Black Marble:</strong> satellite measurements of light at night (about 500 m squares), used to spot stretches with no light at all.</li>
              <li><strong>Mapillary:</strong> streetlights detected in street-level photos.</li>
              <li><strong>GHSL (European Commission):</strong> built-up areas, used to spot empty stretches through fields, forest or ghats.</li>
              <li><strong>No crime statistics:</strong> they are too coarse for choosing a street and would label whole neighbourhoods as dangerous.</li>
            </ul>
            <p style={{ margin: '8px 0 0', fontSize: '12px' }}>
              Scores are estimates, not guarantees. Where lighting is not mapped it is estimated, and every route says so.
            </p>
          </section>

          {/* Coverage */}
          <section style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '12px' }}>
            <h3 style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <MapPin size={14} color="var(--accent-amber)" /> Coverage
            </h3>
            <p style={{ margin: 0, fontSize: '12px' }}>
              The night map covers Maharashtra, starting with Pune, and is rebuilt every week from fresh data. Elsewhere in India, Lantern uses online routing services with a simpler safety estimate.
            </p>
          </section>
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '12px 20px',
            borderTop: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            backgroundColor: 'var(--surface-elevated)'
          }}
        >
          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
            Lantern Open Research Initiative · 2026
          </div>
          <button
            onClick={onClose}
            className="btn-civic"
            style={{
              backgroundColor: 'var(--accent-amber)',
              color: '#000',
              fontWeight: 600,
              padding: '6px 16px',
              borderRadius: '6px'
            }}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
