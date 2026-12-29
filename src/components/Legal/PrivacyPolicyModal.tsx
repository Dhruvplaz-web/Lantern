import React from 'react';
import { X, ShieldCheck, Lock, EyeOff, Database, FileText } from 'lucide-react';

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

export const PrivacyPolicyModal: React.FC<Props> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="privacy-title"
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
          maxWidth: '720px',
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
                backgroundColor: 'rgba(16, 185, 129, 0.15)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--safe-emerald)'
              }}
            >
              <ShieldCheck size={18} />
            </div>
            <div>
              <h2 id="privacy-title" style={{ fontSize: '15px', fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>
                Privacy Policy &amp; Data Handling Summary
              </h2>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                How SurakshitPath handles location, local browser storage, and external API requests
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close Privacy Policy"
            className="btn-civic"
            style={{ padding: '6px', borderRadius: '6px', background: 'transparent' }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Body Content */}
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
          {/* Factual Architecture Banner */}
          <div
            style={{
              padding: '12px 14px',
              backgroundColor: 'rgba(59, 130, 246, 0.08)',
              border: '1px solid rgba(59, 130, 246, 0.25)',
              borderRadius: '8px',
              display: 'flex',
              gap: '12px',
              alignItems: 'flex-start'
            }}
          >
            <Lock size={18} color="var(--haven-blue)" style={{ flexShrink: 0, marginTop: '2px' }} />
            <div style={{ fontSize: '12px' }}>
              <strong style={{ color: 'var(--text-primary)' }}>Audit Status &amp; Architecture:</strong> SurakshitPath has not undergone a formal DPDPA 2023 audit or third-party privacy certification. Routing scores and Kalman smoothing run in your browser, while coordinates and search terms are sent to external map, routing, shelter, and weather APIs as described below.
            </div>
          </div>

          <section>
            <h3 style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Database size={14} color="var(--accent-amber)" /> 1. What Data Is Collected &amp; Stored
            </h3>
            <ul style={{ margin: '6px 0 0 18px', padding: 0 }}>
              <li>
                <strong>Device Location:</strong> Browser GPS (`navigator.geolocation`) and, if GPS is unavailable, IP geolocation fallbacks (`freeipapi.com`, `ipwho.is`, `ipapi.co`) are used to center the map, compute distances to nearby facilities, and monitor route deviation.
              </li>
              <li>
                <strong>Local Browser Storage (`localStorage` &amp; IndexedDB):</strong> Stores your latest cached GPS fix (`surakshit_last_gps` with a 2-minute freshness window), signed-in user session and guardian contacts (`firebaseAuthService.ts`), consent preference (`surakshit_storage_consent`), theme/settings, Ride Shield session state, and cached routes/POIs (`surakshit_shelters_*`, `overpass_*`).
              </li>
              <li>
                <strong>Citizen Reports &amp; Ride/Location Endpoints:</strong> Submitting a hazard report or calling backend endpoints sends report details or coordinates to the configured FastAPI backend (`api/surakshit_local.db` or PostgreSQL).
              </li>
            </ul>
          </section>

          <section>
            <h3 style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <EyeOff size={14} color="var(--safe-emerald)" /> 2. Third-Party Services Receiving Coordinates or Queries
            </h3>
            <ul style={{ margin: '6px 0 0 18px', padding: 0 }}>
              <li>
                <strong>Routing &amp; Geocoding:</strong> OSRM servers (`routing.openstreetmap.de`, `router.project-osrm.org`), Photon (`photon.komoot.io`), Nominatim (`nominatim.openstreetmap.org`), and Mappls (`/api/mappls/*`, only when backend keys are configured).
              </li>
              <li>
                <strong>Maps, Weather &amp; Facilities:</strong> OpenStreetMap Overpass mirrors, Open-Meteo (`api.open-meteo.com`), OpenStreetMap tiles, Google Map tiles, NASA GIBS (`gibs.earthdata.nasa.gov`), and your configured backend (`/api/safe-havens`).
              </li>
              <li>
                <strong>User-Triggered Actions:</strong> Firebase Authentication (when configured), optional user-configured AI endpoints (Gemini/Groq/xAI), phone dialer (`tel:112`), and WhatsApp (`api.whatsapp.com` / `whatsapp://`) are invoked only when you trigger sign-in, AI analysis, SOS, or Share. Live cloud telemetry pub/sub is currently disabled.
              </li>
            </ul>
          </section>

          <section>
            <h3 style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <FileText size={14} color="var(--haven-blue)" /> 3. Route Scoring Factors
            </h3>
            <p style={{ margin: 0 }}>
              Road segments are scored using open infrastructure signals (OSM street-lighting tags, road class baselines, nearby POIs, transit stops, police/hospital proximity, and submitted hazard reports) rather than neighbourhood crime records.
            </p>
          </section>

          <section>
            <h3 style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '6px' }}>
              4. Clearing Local Data
            </h3>
            <p style={{ margin: 0 }}>
              You can clear cached coordinates, saved guardians, shelter caches, and preferences at any time by clearing site storage (`localStorage` / IndexedDB) in your browser settings.
            </p>
          </section>

          <section>
            <h3 style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '6px' }}>
              5. Grievance Contact / Data Protection Officer (DPO)
            </h3>
            <p style={{ margin: 0 }}>
              For privacy inquiries or data removal requests, contact the Grievance / Data Protection Officer contact listed below (pending operator confirmation):
              <br />
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: 'var(--accent-amber)' }}>
                privacy-officer@surakshitpath.org · Pune Civic Innovation Cell, Shivaji Nagar, Pune 411005
              </span>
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
            Version 1.2 · Reflects current client &amp; API behaviour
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
            Acknowledge &amp; Close
          </button>
        </div>
      </div>
    </div>
  );
};
