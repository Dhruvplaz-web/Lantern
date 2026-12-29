import React, { useEffect, useRef, useState } from 'react';
import { ChevronRight, X } from 'lucide-react';

interface Props {
  onOpenPrivacy: () => void;
  onOpenTerms: () => void;
  onOpenCookies: () => void;
  onOpenA11y: () => void;
  onOpenAbout: () => void;
  onOpenContact: () => void;
  originName: string;
  destinationName: string;
  corridorLabel?: string;
}

type InfoBadge = 'sdg' | 'dpdpa' | null;

const BADGE_INFO: Record<'sdg' | 'dpdpa', { title: string; summary: string; points: string[] }> = {
  sdg: {
    title: 'UN SDG 5 & 11 Alignment',
    summary: 'Surakshit Path supports safer public mobility for everyone, especially after dark.',
    points: [
      'SDG 5 (Gender Equality): helps commuters spot nearby police, hospitals, and open places at night.',
      'SDG 11 (Sustainable Cities): highlights mapped street lighting gaps and walkable routes using open data.',
    ],
  },
  dpdpa: {
    title: 'DPDPA 2023 (India)',
    summary: 'Built with India’s Digital Personal Data Protection Act, 2023 in mind (draft, pending legal review).',
    points: [
      'Location is used on your device and shared with guardians only while you turn sharing on.',
      'No personal location history is sold or tracked silently; emergency calling works without sign-in.',
    ],
  },
};

export const Footer: React.FC<Props> = ({
  onOpenPrivacy,
  onOpenTerms,
  onOpenCookies,
  onOpenA11y,
  onOpenAbout,
  onOpenContact,
  originName,
  destinationName,
  corridorLabel = 'Surakshit Path Route Planner',
}) => {
  const [openBadge, setOpenBadge] = useState<InfoBadge>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openBadge) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenBadge(null);
    };
    const onClick = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setOpenBadge(null);
      }
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClick);
    };
  }, [openBadge]);

  return (
    <footer
      role="contentinfo"
      className="civic-footer"
      style={{
        backgroundColor: 'var(--surface-card)',
        borderTop: '1px solid var(--border-subtle)',
        padding: '10px 16px',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '12px',
        fontSize: '11px',
        color: 'var(--text-muted)',
        zIndex: 1000,
        position: 'relative',
      }}
    >
      {/* Left: Breadcrumbs & Clickable Info Badges */}
      <div className="footer-breadcrumbs" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--text-secondary)' }}>
          <span style={{ fontWeight: 600, color: 'var(--accent-amber)' }}>{corridorLabel}</span>
          <ChevronRight size={11} />
          <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{originName}</span>
          <ChevronRight size={11} />
          <span style={{ color: 'var(--safe-emerald)', fontWeight: 500 }}>{destinationName}</span>
        </div>

        <span style={{ color: 'var(--border-subtle)' }}>|</span>

        <div ref={popoverRef} style={{ display: 'flex', alignItems: 'center', gap: '6px', position: 'relative' }}>
          <button
            type="button"
            data-testid="footer-sdg-btn"
            aria-expanded={openBadge === 'sdg'}
            onClick={() => setOpenBadge(prev => (prev === 'sdg' ? null : 'sdg'))}
            style={{
              padding: '2px 6px',
              borderRadius: '4px',
              border: '1px solid rgba(16, 185, 129, 0.35)',
              backgroundColor: 'rgba(16, 185, 129, 0.15)',
              color: 'var(--safe-emerald)',
              fontSize: '10px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            SDG 5 &amp; 11
          </button>
          <button
            type="button"
            data-testid="footer-dpdpa-btn"
            aria-expanded={openBadge === 'dpdpa'}
            onClick={() => setOpenBadge(prev => (prev === 'dpdpa' ? null : 'dpdpa'))}
            style={{
              padding: '2px 6px',
              borderRadius: '4px',
              border: '1px solid rgba(59, 130, 246, 0.35)',
              backgroundColor: 'rgba(59, 130, 246, 0.15)',
              color: 'var(--haven-blue)',
              fontSize: '10px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            DPDPA 2023
          </button>

          {openBadge && (
            <div
              role="dialog"
              data-testid={`footer-info-${openBadge}`}
              aria-label={BADGE_INFO[openBadge].title}
              style={{
                position: 'absolute',
                bottom: 'calc(100% + 10px)',
                left: 0,
                width: 'min(300px, calc(100vw - 32px))',
                backgroundColor: 'var(--surface-elevated, #12151e)',
                border: '1px solid var(--border-subtle, #2a2f3e)',
                borderRadius: '10px',
                padding: '12px',
                boxShadow: '0 14px 32px rgba(0, 0, 0, 0.45)',
                zIndex: 2500,
                color: 'var(--text-primary)',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                <strong style={{ fontSize: '12px', color: openBadge === 'sdg' ? 'var(--safe-emerald)' : 'var(--haven-blue)' }}>
                  {BADGE_INFO[openBadge].title}
                </strong>
                <button
                  type="button"
                  aria-label="Close info popup"
                  onClick={() => setOpenBadge(null)}
                  style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '2px' }}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              </div>
              <p style={{ margin: 0, fontSize: '11px', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                {BADGE_INFO[openBadge].summary}
              </p>
              <ul style={{ margin: '2px 0 0 14px', padding: 0, fontSize: '10.5px', color: 'var(--text-muted)', lineHeight: 1.45 }}>
                {BADGE_INFO[openBadge].points.map((pt, idx) => (
                  <li key={idx}>{pt}</li>
                ))}
              </ul>
              {openBadge === 'dpdpa' && (
                <button
                  type="button"
                  onClick={() => {
                    setOpenBadge(null);
                    onOpenPrivacy();
                  }}
                  style={{
                    alignSelf: 'flex-start',
                    marginTop: '4px',
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    color: 'var(--haven-blue)',
                    fontSize: '11px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Read full Privacy Policy →
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Right: Legal & Core Navigation Links */}
      <nav aria-label="Legal & Platform Links" style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
        <button onClick={onOpenAbout} className="footer-link" style={{ background: 'none', border: 'none', padding: 0, color: 'var(--text-muted)', cursor: 'pointer', fontSize: '11px' }}>
          About Us
        </button>
        <button onClick={onOpenContact} className="footer-link" style={{ background: 'none', border: 'none', padding: 0, color: 'var(--text-muted)', cursor: 'pointer', fontSize: '11px' }}>
          Contact &amp; Escalations
        </button>
        <button onClick={onOpenPrivacy} className="footer-link" style={{ background: 'none', border: 'none', padding: 0, color: 'var(--text-muted)', cursor: 'pointer', fontSize: '11px' }}>
          Privacy Policy
        </button>
        <button onClick={onOpenTerms} className="footer-link" style={{ background: 'none', border: 'none', padding: 0, color: 'var(--text-muted)', cursor: 'pointer', fontSize: '11px' }}>
          Terms of Service
        </button>
        <button onClick={onOpenCookies} className="footer-link" style={{ background: 'none', border: 'none', padding: 0, color: 'var(--text-muted)', cursor: 'pointer', fontSize: '11px' }}>
          Cookie Policy
        </button>
        <button onClick={onOpenA11y} className="footer-link" style={{ background: 'none', border: 'none', padding: 0, color: 'var(--text-muted)', cursor: 'pointer', fontSize: '11px' }}>
          Accessibility
        </button>
        <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: 'var(--accent-amber)' }}>
          v1.3.0
        </span>
      </nav>
    </footer>
  );
};
