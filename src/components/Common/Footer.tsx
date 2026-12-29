import React, { useState, useEffect, useRef } from 'react';
import { ChevronRight, ShieldCheck, Globe2, X } from 'lucide-react';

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

type InfoPopupType = 'sdg' | 'dpdpa' | null;

export const Footer: React.FC<Props> = ({
  onOpenPrivacy,
  onOpenTerms,
  onOpenCookies,
  onOpenA11y,
  onOpenAbout,
  onOpenContact,
  originName,
  destinationName,
  corridorLabel = 'National Safe Corridor'
}) => {
  const [activePopup, setActivePopup] = useState<InfoPopupType>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!activePopup) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActivePopup(null);
      }
    };
    const handleMouseDown = (e: MouseEvent) => {
      if (dialogRef.current && !dialogRef.current.contains(e.target as Node)) {
        setActivePopup(null);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleMouseDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleMouseDown);
    };
  }, [activePopup]);

  return (
    <footer
      role="contentinfo"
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
        zIndex: 1000
      }}
    >
      {/* Left: Breadcrumbs & Info Popups */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--text-secondary)' }}>
          <span style={{ fontWeight: 600, color: 'var(--accent-amber)' }}>{corridorLabel}</span>
          <ChevronRight size={11} />
          <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{originName}</span>
          <ChevronRight size={11} />
          <span style={{ color: 'var(--safe-emerald)', fontWeight: 500 }}>{destinationName}</span>
        </div>

        <span style={{ color: 'var(--border-subtle)' }}>|</span>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <button
            type="button"
            onClick={() => setActivePopup(prev => (prev === 'sdg' ? null : 'sdg'))}
            aria-haspopup="dialog"
            aria-expanded={activePopup === 'sdg'}
            style={{
              padding: '2px 7px',
              borderRadius: '4px',
              backgroundColor: 'rgba(16, 185, 129, 0.15)',
              color: 'var(--safe-emerald)',
              border: '1px solid rgba(16, 185, 129, 0.35)',
              fontSize: '10px',
              fontWeight: 700,
              cursor: 'pointer'
            }}
          >
            SDG 5 &amp; 11
          </button>
          <button
            type="button"
            onClick={() => setActivePopup(prev => (prev === 'dpdpa' ? null : 'dpdpa'))}
            aria-haspopup="dialog"
            aria-expanded={activePopup === 'dpdpa'}
            style={{
              padding: '2px 7px',
              borderRadius: '4px',
              backgroundColor: 'rgba(59, 130, 246, 0.15)',
              color: 'var(--haven-blue)',
              border: '1px solid rgba(59, 130, 246, 0.35)',
              fontSize: '10px',
              fontWeight: 700,
              cursor: 'pointer'
            }}
          >
            DPDPA 2023
          </button>
        </div>
      </div>

      {/* Right: Legal & Core Navigation Links */}
      <nav aria-label="Legal & Platform Links" style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={onOpenAbout}
          className="footer-link"
          style={{ background: 'none', border: 'none', padding: 0, color: 'var(--text-muted)', cursor: 'pointer', fontSize: '11px' }}
        >
          About Us
        </button>

        <button
          type="button"
          onClick={onOpenContact}
          className="footer-link"
          style={{ background: 'none', border: 'none', padding: 0, color: 'var(--text-muted)', cursor: 'pointer', fontSize: '11px' }}
        >
          Contact &amp; Escalations
        </button>

        <button
          type="button"
          onClick={onOpenPrivacy}
          className="footer-link"
          style={{ background: 'none', border: 'none', padding: 0, color: 'var(--text-muted)', cursor: 'pointer', fontSize: '11px' }}
        >
          Privacy Policy
        </button>

        <button
          type="button"
          onClick={onOpenTerms}
          className="footer-link"
          style={{ background: 'none', border: 'none', padding: 0, color: 'var(--text-muted)', cursor: 'pointer', fontSize: '11px' }}
        >
          Terms of Service
        </button>

        <button
          type="button"
          onClick={onOpenCookies}
          className="footer-link"
          style={{ background: 'none', border: 'none', padding: 0, color: 'var(--text-muted)', cursor: 'pointer', fontSize: '11px' }}
        >
          Cookie Policy
        </button>

        <button
          type="button"
          onClick={onOpenA11y}
          className="footer-link"
          style={{ background: 'none', border: 'none', padding: 0, color: 'var(--text-muted)', cursor: 'pointer', fontSize: '11px' }}
        >
          Accessibility
        </button>

        <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: 'var(--accent-amber)' }}>
          v1.2.0-prod
        </span>
        <a
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noopener noreferrer"
          style={{ fontSize: '10px', color: 'var(--text-muted)', textDecoration: 'underline' }}
        >
          © OpenStreetMap contributors
        </a>
      </nav>

      {/* Accessible Info Popup for DPDPA 2023 & SDG 5 & 11 */}
      {activePopup && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(5, 7, 10, 0.72)',
            backdropFilter: 'blur(4px)',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px'
          }}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="footer-info-popup-title"
            style={{
              width: '100%',
              maxWidth: '520px',
              backgroundColor: 'var(--surface-card, #141821)',
              border: `1px solid ${activePopup === 'dpdpa' ? 'rgba(59, 130, 246, 0.45)' : 'rgba(16, 185, 129, 0.45)'}`,
              borderRadius: '12px',
              boxShadow: '0 20px 50px rgba(0, 0, 0, 0.75)',
              color: 'var(--text-primary, #f8fafc)',
              overflow: 'hidden'
            }}
          >
            <div
              style={{
                padding: '14px 18px',
                borderBottom: '1px solid var(--border-subtle, rgba(255, 255, 255, 0.1))',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                backgroundColor: 'var(--surface-elevated, #1c2230)'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                {activePopup === 'dpdpa' ? (
                  <ShieldCheck size={17} color="var(--haven-blue, #60a5fa)" />
                ) : (
                  <Globe2 size={17} color="var(--safe-emerald, #34d399)" />
                )}
                <h2 id="footer-info-popup-title" style={{ margin: 0, fontSize: '14px', fontWeight: 800 }}>
                  {activePopup === 'dpdpa'
                    ? 'DPDPA 2023 — How SurakshitPath Handles Data'
                    : 'SDG 5 & SDG 11 — Design Alignment'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setActivePopup(null)}
                aria-label="Close popup"
                className="btn-civic"
                style={{ padding: '4px', background: 'transparent', border: '1px solid var(--border-subtle)', borderRadius: '6px', cursor: 'pointer', color: 'var(--text-muted)' }}
              >
                <X size={15} />
              </button>
            </div>

            {activePopup === 'dpdpa' ? (
              <div style={{ padding: '16px 18px', fontSize: '12px', lineHeight: 1.55, color: 'var(--text-secondary, #cbd5e1)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <p style={{ margin: 0 }}>
                  <strong>About DPDPA 2023:</strong> India&apos;s Digital Personal Data Protection Act, 2023 sets rules for processing digital personal data with user notice, purpose limits, and erasure controls. <em>SurakshitPath has not undergone a formal DPDPA compliance audit or certification.</em>
                </p>
                <ul style={{ margin: 0, paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <li>
                    <strong>Location:</strong> Browser GPS (<code>navigator.geolocation</code>) and, if GPS is unavailable, IP geolocation fallbacks (<code>freeipapi.com</code>, <code>ipwho.is</code>, <code>ipapi.co</code>) are used to center the map, find nearby places, and run route-deviation checks.
                  </li>
                  <li>
                    <strong>Stored locally on your device:</strong> Last cached GPS fix (<code>surakshit_last_gps</code>), signed-in user profile and guardian contacts in <code>localStorage</code>, consent/theme settings, ride-shield session state, and cached nearby shelters/routes.
                  </li>
                  <li>
                    <strong>Sent to external services during normal use:</strong> Coordinates and search terms are sent to the configured backend (<code>/api/safe-havens</code>), OpenStreetMap/OSRM routers, Overpass/Photon/Nominatim, Open-Meteo (weather), and map/satellite tile servers. WhatsApp or <code>tel:112</code> opens only when you click SOS/Share.
                  </li>
                </ul>
              </div>
            ) : (
              <div style={{ padding: '16px 18px', fontSize: '12px', lineHeight: 1.55, color: 'var(--text-secondary, #cbd5e1)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <p style={{ margin: 0 }}>
                  These badges describe the safety goals behind SurakshitPath&apos;s features — not third-party UN endorsement or certification:
                </p>
                <ul style={{ margin: 0, paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <li>
                    <strong>SDG 5 (Gender Equality):</strong> Supports safer late-hour mobility for women and vulnerable commuters with 1-tap SOS (<code>112</code>), Sakhi One Stop Centre listings, Ride Shield check-ins, and guardian share links.
                  </li>
                  <li>
                    <strong>SDG 11 (Sustainable Cities &amp; Communities):</strong> Scores road corridors using open physical infrastructure signals (lighting tags, activity proxies, transit access, police/hospitals) rather than neighbourhood crime labels, paired with the Civic Admin hazard/dark-spot view.
                  </li>
                </ul>
              </div>
            )}
          </div>
        </div>
      )}
    </footer>
  );
};

export default Footer;
