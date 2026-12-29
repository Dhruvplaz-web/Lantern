import React from 'react';
import { Route, Shield, ShieldAlert, ArrowRight } from 'lucide-react';

export interface OpeningPageProps {
  onStartPlanning: () => void;
  onOpenSos: () => void;
}

const NightRouteIllustration: React.FC = () => (
  <div className="opening-illustration-card" aria-label="Illustration comparing a lit route and a faster darker route on a night map">
    <span className="opening-illustration-badge">Illustration</span>
    <svg
      className="opening-map-svg"
      viewBox="0 0 420 250"
      role="img"
      aria-labelledby="opening-map-title opening-map-desc"
      xmlns="http://www.w3.org/2000/svg"
    >
      <title id="opening-map-title">Illustrative night map route comparison</title>
      <desc id="opening-map-desc">
        Stylized night street map showing a faster darker dashed shortcut beside a longer lit route highlighted with soft amber and green streetlamp glows.
      </desc>
      <defs>
        <linearGradient id="spLitStroke" x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#10b981" />
          <stop offset="55%" stopColor="#34d399" />
          <stop offset="100%" stopColor="#f59e0b" />
        </linearGradient>
        <radialGradient id="spLampGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="rgba(245, 158, 11, 0.55)" />
          <stop offset="45%" stopColor="rgba(16, 185, 129, 0.18)" />
          <stop offset="100%" stopColor="rgba(16, 185, 129, 0)" />
        </radialGradient>
        <linearGradient id="spMapBg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#090d14" />
          <stop offset="100%" stopColor="#111722" />
        </linearGradient>
        <filter id="spRouteGlow" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="3.2" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* Dark night map backdrop */}
      <rect x="0" y="0" width="420" height="250" rx="14" fill="url(#spMapBg)" />

      {/* City block silhouettes */}
      <g fill="rgba(148, 163, 184, 0.05)" stroke="rgba(148, 163, 184, 0.09)" strokeWidth="1">
        <rect x="24" y="24" width="66" height="44" rx="5" />
        <rect x="104" y="20" width="76" height="36" rx="5" />
        <rect x="196" y="22" width="84" height="46" rx="5" />
        <rect x="298" y="22" width="96" height="54" rx="5" />
        <rect x="28" y="84" width="54" height="62" rx="5" />
        <rect x="100" y="74" width="78" height="48" rx="5" />
        <rect x="196" y="84" width="86" height="56" rx="5" />
        <rect x="300" y="92" width="92" height="66" rx="5" />
        <rect x="26" y="162" width="74" height="58" rx="5" />
        <rect x="118" y="140" width="64" height="72" rx="5" />
        <rect x="202" y="158" width="80" height="64" rx="5" />
        <rect x="300" y="174" width="92" height="50" rx="5" />
      </g>

      {/* Subtle street grid */}
      <g stroke="rgba(148, 163, 184, 0.14)" strokeWidth="2" fill="none">
        <path d="M0 68 L420 68" />
        <path d="M0 150 L420 150" />
        <path d="M92 0 L92 250" />
        <path d="M188 0 L188 250" />
        <path d="M292 0 L292 250" />
      </g>

      {/* Ambient light pools along the illustrative lit corridor */}
      <g className="opening-lamp-pools">
        <circle cx="92" cy="186" r="24" fill="url(#spLampGlow)" />
        <circle cx="152" cy="150" r="22" fill="url(#spLampGlow)" />
        <circle cx="240" cy="150" r="26" fill="url(#spLampGlow)" />
        <circle cx="292" cy="116" r="24" fill="url(#spLampGlow)" />
        <circle cx="332" cy="68" r="26" fill="url(#spLampGlow)" />
      </g>

      {/* Faster, darker shortcut */}
      <path
        d="M 66 198 C 110 112, 200 92, 344 64"
        fill="none"
        stroke="#475569"
        strokeWidth="3.5"
        strokeDasharray="6 7"
        strokeLinecap="round"
        opacity="0.85"
      />
      <g transform="translate(142, 74)">
        <rect x="0" y="0" width="92" height="22" rx="11" fill="rgba(15, 23, 42, 0.9)" stroke="rgba(100, 116, 139, 0.5)" strokeWidth="1" />
        <text x="46" y="14.5" textAnchor="middle" fill="#cbd5e1" fontSize="10" fontWeight="700" fontFamily="system-ui, -apple-system, sans-serif">
          Faster · darker
        </text>
      </g>

      {/* Illustrative lit route (draws in cleanly; static under prefers-reduced-motion) */}
      <path
        className="opening-lit-route-glow"
        d="M 66 198 L 92 186 L 92 150 L 292 150 L 292 68 L 344 64"
        fill="none"
        stroke="url(#spLitStroke)"
        strokeWidth="7"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.28"
        filter="url(#spRouteGlow)"
        pathLength="100"
      />
      <path
        className="opening-lit-route-line"
        d="M 66 198 L 92 186 L 92 150 L 292 150 L 292 68 L 344 64"
        fill="none"
        stroke="url(#spLitStroke)"
        strokeWidth="4.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        pathLength="100"
      />

      {/* Lit route lamp dots */}
      <g className="opening-lamp-dots" fill="#fbbf24">
        <circle cx="92" cy="186" r="2.6" />
        <circle cx="145" cy="150" r="2.6" />
        <circle cx="215" cy="150" r="2.6" />
        <circle cx="292" cy="128" r="2.6" />
        <circle cx="292" cy="76" r="2.6" />
      </g>

      {/* Lit route label */}
      <g transform="translate(178, 162)">
        <rect x="0" y="0" width="68" height="22" rx="11" fill="rgba(6, 78, 59, 0.9)" stroke="rgba(16, 185, 129, 0.65)" strokeWidth="1" />
        <text x="34" y="14.5" textAnchor="middle" fill="#a7f3d0" fontSize="10" fontWeight="800" fontFamily="system-ui, -apple-system, sans-serif">
          Lit route
        </text>
      </g>

      {/* Start marker */}
      <g transform="translate(66, 198)">
        <circle r="10" fill="rgba(16, 185, 129, 0.25)" />
        <circle r="6" fill="#10b981" stroke="#022c22" strokeWidth="2" />
      </g>
      <text x="66" y="223" textAnchor="middle" fill="#e2e8f0" fontSize="10" fontWeight="700" fontFamily="system-ui, -apple-system, sans-serif">
        Start
      </text>

      {/* Destination marker */}
      <g transform="translate(344, 64)">
        <circle r="11" fill="rgba(245, 158, 11, 0.28)" />
        <circle r="6.5" fill="#f59e0b" stroke="#451a03" strokeWidth="2" />
      </g>
      <text x="344" y="45" textAnchor="middle" fill="#fde68a" fontSize="10" fontWeight="700" fontFamily="system-ui, -apple-system, sans-serif">
        Destination
      </text>
    </svg>
  </div>
);

export const OpeningPage: React.FC<OpeningPageProps> = ({ onStartPlanning, onOpenSos }) => {
  return (
    <div
      className="opening-page"
      data-testid="opening-page"
      role="region"
      aria-label="Welcome to Surakshit Path"
    >
      <div className="opening-page-inner">
        {/* Top bar: Logo + Name and immediate SOS trigger */}
        <header className="opening-topbar">
          <div className="opening-brand">
            <div className="opening-brand-ring">
              <img src="/logo-icon.jpg" alt="Surakshit Path logo" />
            </div>
            <span className="opening-brand-name">Surakshit Path</span>
          </div>

          <button
            type="button"
            onClick={onOpenSos}
            className="opening-sos-btn"
            data-testid="opening-sos-btn"
            aria-label="Open emergency SOS options"
          >
            <ShieldAlert size={15} aria-hidden="true" />
            <span>SOS</span>
          </button>
        </header>

        {/* Hero section: button stays visible above the fold at 360x640 */}
        <main className="opening-hero">
          <div className="opening-hero-copy">
            <h1 className="opening-headline">Know your route before you walk it</h1>
            <p className="opening-subline">
              Compare routes by lighting, activity and nearby help. You make the final choice.
            </p>
            <div className="opening-cta-row">
              <button
                type="button"
                onClick={onStartPlanning}
                className="opening-cta-btn"
                data-testid="opening-plan-btn"
              >
                <span>Plan my route</span>
                <ArrowRight size={17} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="opening-hero-visual">
            <NightRouteIllustration />
          </div>
        </main>

        {/* Three honest capability cards */}
        <section className="opening-cards-grid" aria-label="What Surakshit Path helps you do">
          <article className="opening-feature-card">
            <div className="opening-card-icon opening-icon-amber">
              <Route size={18} aria-hidden="true" />
            </div>
            <h2>Compare routes</h2>
            <p>
              View estimated street lighting, activity proxies, and travel time side by side before choosing a road.
            </p>
          </article>

          <article className="opening-feature-card">
            <div className="opening-card-icon opening-icon-blue">
              <Shield size={18} aria-hidden="true" />
            </div>
            <h2>Find nearby help</h2>
            <p>
              Browse mapped police stations, hospitals, and women&apos;s centres with clear source labels and hours status.
            </p>
          </article>

          <article className="opening-feature-card">
            <div className="opening-card-icon opening-icon-red">
              <ShieldAlert size={18} aria-hidden="true" />
            </div>
            <h2>SOS</h2>
            <p>
              Open direct 112 and helpline dialing, siren, screen strobe, and manual guardian messages whenever needed.
            </p>
          </article>
        </section>
      </div>
    </div>
  );
};

export default OpeningPage;
