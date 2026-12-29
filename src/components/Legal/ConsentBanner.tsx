import React, { useState, useEffect } from 'react';
import { ShieldCheck, Check, X } from 'lucide-react';

interface Props {
  onOpenCookiePolicy: () => void;
  onOpenPrivacyPolicy: () => void;
}

export const ConsentBanner: React.FC<Props> = ({ onOpenCookiePolicy, onOpenPrivacyPolicy }) => {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    try {
      const consent = localStorage.getItem('surakshit_storage_consent');
      if (!consent) {
        setIsVisible(true);
      }
    } catch {
      // Storage access blocked or restricted
    }
  }, []);

  const handleAccept = () => {
    try {
      localStorage.setItem('surakshit_storage_consent', 'accepted');
    } catch {
      // Ignore
    }
    setIsVisible(false);
  };

  if (!isVisible) return null;

  return (
    <aside
      className="consent-banner-card"
      data-testid="privacy-consent-banner"
      aria-label="Privacy and Storage Consent"
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <div
            style={{
              width: '24px',
              height: '24px',
              borderRadius: '50%',
              backgroundColor: 'rgba(245, 158, 11, 0.15)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--accent-amber)',
              flexShrink: 0
            }}
          >
            <ShieldCheck size={14} />
          </div>
          <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-primary)' }}>
            Privacy Notice
          </span>
        </div>
        <button
          onClick={handleAccept}
          className="btn-civic"
          style={{ padding: '2px', border: 'none', background: 'transparent' }}
          title="Dismiss"
          aria-label="Dismiss privacy notice"
        >
          <X size={14} />
        </button>
      </div>

      <div style={{ fontSize: '11px', lineHeight: 1.45, color: 'var(--text-secondary)' }}>
        Surakshit Path uses no advertising or tracking cookies. To plan routes, your start and end points are sent to routing and map services; local storage keeps your settings and offline route data on this device.{' '}
        <button
          onClick={onOpenPrivacyPolicy}
          style={{
            background: 'none',
            border: 'none',
            color: 'var(--safe-emerald)',
            textDecoration: 'underline',
            cursor: 'pointer',
            padding: 0,
            font: 'inherit'
          }}
        >
          Privacy Policy
        </button>.
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '6px' }}>
        <button
          onClick={onOpenCookiePolicy}
          className="btn-civic"
          style={{ padding: '4px 8px', fontSize: '10px' }}
        >
          Storage Details
        </button>
        <button
          onClick={handleAccept}
          className="btn-civic"
          style={{
            backgroundColor: 'var(--accent-amber)',
            color: '#000',
            fontWeight: 700,
            fontSize: '11px',
            padding: '5px 12px',
            borderRadius: '6px'
          }}
        >
          <Check size={12} /> Got It
        </button>
      </div>
    </aside>
  );
};
