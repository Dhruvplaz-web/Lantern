import React from 'react';
import { getSiteConfig } from '../../config/site';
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
                Privacy Policy &amp; Data Protection Charter
              </h2>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                Written with India's DPDPA 2023 in mind · draft, pending legal review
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
          {/* Key Principle Banner */}
          <div
            style={{
              padding: '12px 14px',
              backgroundColor: 'rgba(16, 185, 129, 0.08)',
              border: '1px solid rgba(16, 185, 129, 0.25)',
              borderRadius: '8px',
              display: 'flex',
              gap: '12px',
              alignItems: 'flex-start'
            }}
          >
            <Lock size={18} color="var(--safe-emerald)" style={{ flexShrink: 0, marginTop: '2px' }} />
            <div style={{ fontSize: '12px' }}>
              <strong style={{ color: 'var(--text-primary)' }}>In short:</strong> Surakshit Path does not sell your data, show ads or build advertising profiles. To plan routes, some location data has to be sent to the services listed below; nothing else leaves your device unless you choose to submit a report or share a trip.
            </div>
          </div>

          <section>
            <h3 style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Database size={14} color="var(--accent-amber)" /> 1. Data Collection &amp; Scope
            </h3>
            <p style={{ margin: 0 }}>
              Under India's Digital Personal Data Protection Act (DPDPA), 2023, we collect only the minimal technical data strictly necessary to plan safe corridors:
            </p>
            <ul style={{ margin: '8px 0 0 18px', padding: 0 }}>
              <li><strong>Start and destination points:</strong> sent to routing services (Surakshit Path's server, which forwards to MapmyIndia/Mappls, and the public OSRM servers or an optional operator-configured Valhalla instance) to compute routes, and to Komoot Photon / Mappls when searching for places (OpenStreetMap Nominatim is called only when looking up a pinned coordinate). Surakshit Path's server keeps route answers in memory for a few minutes to avoid repeat requests and never writes them to disk.</li>
              <li><strong>Your live position:</strong> used on your device for navigation (starting with a fast network fix, then refining via GPS). If browser geolocation times out or is unavailable (not when you deny permission), your browser may call <code>ipapi.co</code> solely to center the map on your approximate city; that guess is never used as a route start point. Your position is sent to Surakshit Path's server only while you choose to share it with a guardian. The server keeps your latest position and a short trail (about the last 30 points) and deletes them as soon as you stop sharing or the time you chose runs out; the empty share record is removed 24 hours later. Anyone with your share link can see your position while sharing is on. Cab Ride Shield trip details are kept in server memory for up to 12 hours and not written to disk.</li>
              <li><strong>Hazard reports:</strong> the text, category, location and optional photo you submit are stored on Surakshit Path's server and shown to other users for 24 hours. To stop one person reporting the same spot repeatedly we store a one-way keyed hash of your IP address, never the address itself.</li>
              <li><strong>Map and data providers:</strong> loading the map contacts OpenStreetMap tile servers, CARTO's basemap servers (night map, and as a backup when OpenStreetMap tiles fail), and NASA GIBS if you pick the night-lights layer; nearby transit stops, closures and shelters are looked up via the OpenStreetMap Overpass API. These providers see your IP address and the map area you are viewing, as with any website.</li>
              <li><strong>Optional AI photo check:</strong> only if you tick the box on a hazard report, the photo, category and description are sent through Surakshit Path's server to Google Gemini for that one check. Surakshit Path does not store them for the check, and the result is only a suggestion. Google's own terms apply to that request.</li>
              <li><strong>Abuse protection:</strong> to rate-limit requests, Surakshit Path's server briefly keeps a one-way keyed hash of your IP address with a timestamp (never the address itself); these entries are discarded after the limit window (minutes to an hour).</li>
              <li><strong>Safe-arrival timer (optional):</strong> if you set a &quot;reach by&quot; time when sharing, the server stores that time with the share. If it passes and you have not tapped &quot;I&apos;ve arrived&quot; or stopped sharing, people with your link keep seeing your last position, battery level and short trail until the share record is deleted 24 hours later, because that is when they need it most. Tapping &quot;I&apos;ve arrived&quot; or &quot;Stop sharing&quot; deletes your position at once.</li>
              <li><strong>Guardian alerts:</strong> if a guardian turns on alerts on their phone, their browser&apos;s push address is stored with your share (at most 5 devices) and deleted with it. Alerts are delivered by the guardian&apos;s browser maker (for example Google, Apple or Mozilla), which sees the alert text (your share name and &quot;late&quot;, &quot;SOS&quot; or &quot;arrived&quot;). The tracking link itself stays on the guardian&apos;s phone.</li>
              <li><strong>SOS text messages:</strong> &quot;Text my guardians&quot; opens your phone&apos;s own SMS app with your location filled in; you send it. Surakshit Path does not see or store the message.</li>
              <li><strong>Trip feedback (optional):</strong> &quot;How did this trip feel?&quot; stores your answer, any tags and note, the hour, travel mode, route type and the route&apos;s predicted safety score. No name, account, IP address or location is stored with it. Summaries are visible only to Surakshit Path&apos;s administrators.</li>
              <li><strong>Saved on your device:</strong> the app itself, map tiles you viewed and night-map files for areas you used are stored in your browser so Surakshit Path works offline. They contain map data, not personal data, and you can clear them in your browser settings.</li>
              <li><strong>Organisation accounts (staff only):</strong> city staff and other organisation members sign in; we store their name, email, organisation, role and an audit log of changes they make (for example report status updates).</li>
              <li><strong>Sign-in (optional):</strong> handled by Google Firebase Authentication if you choose to log in.</li>
            </ul>
          </section>

          <section>
            <h3 style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <EyeOff size={14} color="var(--safe-emerald)" /> 2. Anti-Redlining &amp; Algorithmic Fairness
            </h3>
            <p style={{ margin: 0 }}>
              Surakshit Path does not use crime statistics, which would label whole neighbourhoods. Roads are scored from open map data: road type, mapped lighting and streetlights (OpenStreetMap and Mapillary street photos), NASA satellite night-light measurements, EU built-up-area maps, places open at the hour you travel, nearby police stations, hospitals and transit, and community reports confirmed by several people. These are estimates, not measurements, and contain no personal data.
            </p>
          </section>

          <section>
            <h3 style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <FileText size={14} color="var(--haven-blue)" /> 3. Guardian &amp; Emergency Telemetry Sharing
            </h3>
            <p style={{ margin: 0 }}>
              When activating Guardian Mode or triggering the National 112 emergency escalation:
            </p>
            <ul style={{ margin: '8px 0 0 18px', padding: 0 }}>
              <li>Live sharing ends at the time you choose (up to 12 hours with a safe-arrival timer), when you tap &quot;I&apos;ve arrived&quot;, or when you press Stop; the shared position is then deleted immediately (except after a missed arrival time, see above).</li>
              <li>The share link contains a secret key; Surakshit Path stores only a one-way hash of it. Anyone you forward the link to can see your position while sharing is on.</li>
              <li>Route-deviation checks run on your device.</li>
              <li>Calling 112 uses your phone's dialler; Surakshit Path does not contact emergency services on your behalf.</li>
            </ul>
          </section>

          <section>
            <h3 style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '6px' }}>
              4. Data Retention &amp; Erasure (Right to be Forgotten)
            </h3>
            <p style={{ margin: 0 }}>
              Live positions: deleted when sharing ends (missed arrival: within 24 hours). Share records and guardian alert addresses: 24 hours after the share ends. Hazard reports: shown for 24 hours, kept for city follow-up. Trip feedback: anonymous, kept to improve safety estimates. Rate-limit entries: minutes to an hour. Data on your device (app, map tiles, night maps, settings) can be cleared at any time in your browser settings or with the offline cache wipe in the footer.
            </p>
          </section>

          <section>
            <h3 style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '6px' }}>
              5. Privacy Contact
            </h3>
            <p style={{ margin: 0 }}>
              For data requests or privacy grievances, contact:
              <br />
              {getSiteConfig().privacyEmail ? (
                <a href={`mailto:${getSiteConfig().privacyEmail}`} style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: 'var(--accent-amber)' }}>
                  {getSiteConfig().privacyEmail}
                </a>
              ) : (
                <span style={{ fontSize: '11px' }}>
                  A grievance contact has not been configured for this deployment yet. Until it is, open an issue at{' '}
                  <a href={getSiteConfig().issuesUrl} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent-amber)' }}>the project&apos;s GitHub page</a>{' '}
                  (public; do not include personal details).
                </span>
              )}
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
            Effective Date: December 2026 · Version 1.3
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
