import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { RouteOption, RouteManeuver, SafeHaven, TravelProfile } from '../../types/routing';
import { FEATURES } from '../../config/features';
import {
  useBatteryLevel,
  findNearestHelpPoint,
  formatShortDistance,
} from '../../hooks/useBatteryLevel';
import {
  Volume2,
  VolumeX,
  Play,
  Pause,
  ChevronLeft,
  ChevronRight,
  X,
  Crosshair,
  AlertTriangle,
  ShieldCheck,
  Footprints,
  Bike,
  Car,
  CornerUpLeft,
  CornerUpRight,
  ArrowUp,
  RotateCcw,
  Moon,
  Sun,
  PhoneCall,
  Share2,
  Siren,
  BatteryLow,
  MapPin
} from 'lucide-react';

interface Props {
  route: RouteOption;
  activeManeuverIndex: number;
  onSelectManeuver: (index: number) => void;
  onExitNavigation: () => void;
  isSimulating: boolean;
  onToggleSimulation: () => void;
  onRecenterCloseUp: () => void;
  travelProfile: TravelProfile;
  safeHavens?: SafeHaven[];
  currentPosition?: [number, number];
  onOpenShareLive?: () => void;
  onOpenSos?: () => void;
}

export const NavigationCockpitHud: React.FC<Props> = ({
  route,
  activeManeuverIndex,
  onSelectManeuver,
  onExitNavigation,
  isSimulating,
  onToggleSimulation,
  onRecenterCloseUp,
  travelProfile,
  safeHavens,
  currentPosition,
  onOpenShareLive,
  onOpenSos
}) => {
  const [isVoiceEnabled, setIsVoiceEnabled] = useState(true);
  const [isNightHud, setIsNightHud] = useState(false);
  const [lowBatteryDismissed, setLowBatteryDismissed] = useState(false);
  const battery = useBatteryLevel(0.2);

  const refOrigin = currentPosition ?? route.coordinates?.[0];
  const nearestHelp = useMemo(
    () => findNearestHelpPoint(refOrigin, safeHavens),
    [refOrigin?.[0], refOrigin?.[1], safeHavens]
  );

  // Allow Escape to return from Night HUD to standard navigation view
  useEffect(() => {
    if (!isNightHud) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsNightHud(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isNightHud]);

  const maneuvers = route.maneuvers && route.maneuvers.length > 0
    ? route.maneuvers
    : [
        {
          id: 'default_m',
          type: 'depart' as const,
          instruction: 'Proceed along safe lit arterial boulevard',
          roadName: route.name,
          coordinates: route.coordinates[0] || [18.6186, 73.7483],
          distanceMeters: route.distanceMeters,
          durationSeconds: route.durationMinutes * 60,
          safetyScore: route.safetyScore,
          lightingLux: 0,
          isRecommended: route.isRecommendedNightRoute !== false
        }
      ];

  const currentManeuver: RouteManeuver = maneuvers[Math.min(activeManeuverIndex, maneuvers.length - 1)];
  const nextManeuver: RouteManeuver | undefined = maneuvers[activeManeuverIndex + 1];

  // Voice guidance announcement on turn change
  useEffect(() => {
    if (!isVoiceEnabled || !window.speechSynthesis || !currentManeuver) return;

    window.speechSynthesis.cancel();
    const textToSpeak = `In ${currentManeuver.distanceMeters} meters, ${currentManeuver.instruction}. ${
      currentManeuver.warningAlert ? 'Caution: ' + currentManeuver.warningAlert : 'Safe lit corridor.'
    }`;
    const utterance = new SpeechSynthesisUtterance(textToSpeak);
    utterance.rate = 1.05;
    utterance.pitch = 1.0;
    window.speechSynthesis.speak(utterance);

    return () => {
      window.speechSynthesis.cancel();
    };
  }, [activeManeuverIndex, isVoiceEnabled, currentManeuver]);

  const getManeuverIcon = (maneuver: RouteManeuver) => {
    const mod = maneuver.modifier || 'straight';
    const type = maneuver.type;

    if (type === 'roundabout') return <RotateCcw size={28} className="text-white" />;
    if (mod.includes('left')) return <CornerUpLeft size={28} className="text-white" />;
    if (mod.includes('right')) return <CornerUpRight size={28} className="text-white" />;
    return <ArrowUp size={28} className="text-white" />;
  };

  const getProfileIcon = () => {
    switch (travelProfile) {
      case 'pedestrian': return <Footprints size={15} />;
      case 'two_wheeler': return <Bike size={15} />;
      case 'four_wheeler': return <Car size={15} />;
    }
  };

  // Calculate ETA time string
  const arrivalTime = new Date(Date.now() + route.durationMinutes * 60000).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit'
  });

  if (FEATURES.nightHud && isNightHud) {
    const hudOverlay = (
      <div
        role="region"
        aria-label="Low-power Night Walk HUD"
        data-testid="night-walk-hud"
        style={{
          pointerEvents: 'auto',
          position: 'fixed',
          inset: 0,
          zIndex: 9000,
          backgroundColor: '#000000',
          color: '#f8fafc',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: 'max(20px, env(safe-area-inset-top)) 16px max(20px, env(safe-area-inset-bottom))',
          boxSizing: 'border-box',
        }}
      >
        {/* Top bar: mode label, battery (only when supported), exit */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
            <Moon size={18} color="#f59e0b" />
            <span style={{ fontSize: '13px', fontWeight: 800, letterSpacing: '0.04em', textTransform: 'uppercase', color: '#fde68a' }}>
              Night-Walk HUD
            </span>
            {battery.supported && battery.level !== null && (
              <span
                data-testid="night-hud-battery"
                style={{
                  fontSize: '12px',
                  fontWeight: 700,
                  color: battery.isLow ? '#fca5a5' : '#94a3b8',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {Math.round(battery.level * 100)}%
              </span>
            )}
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              onClick={() => setIsNightHud(false)}
              className="btn-civic"
              style={{
                minHeight: '44px',
                padding: '0 12px',
                backgroundColor: '#18181b',
                border: '1px solid #3f3f46',
                color: '#f8fafc',
                fontWeight: 700,
                fontSize: '12px',
              }}
            >
              <Sun size={14} /> Map view
            </button>
            <button
              type="button"
              onClick={onExitNavigation}
              aria-label="Exit navigation"
              className="btn-civic"
              style={{
                minHeight: '44px',
                minWidth: '44px',
                justifyContent: 'center',
                backgroundColor: '#18181b',
                border: '1px solid #3f3f46',
                color: '#f8fafc',
              }}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Center: Giant ETA + Next Help Point */}
        <div style={{ textAlign: 'center', padding: '16px 0' }}>
          <div style={{ fontSize: '12px', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
            Remaining ({travelProfile.replace('_', ' ')})
          </div>
          <div
            data-testid="night-hud-eta"
            style={{
              fontSize: '56px',
              fontWeight: 900,
              lineHeight: 1.05,
              color: '#f8fafc',
              fontVariantNumeric: 'tabular-nums',
              marginTop: '6px',
            }}
          >
            {route.durationMinutes} min
          </div>
          <div style={{ fontSize: '15px', color: '#cbd5e1', marginTop: '6px', fontVariantNumeric: 'tabular-nums' }}>
            ETA {arrivalTime} · {(route.distanceMeters / 1000).toFixed(1)} km
          </div>

          <div
            data-testid="night-hud-next-help"
            style={{
              marginTop: '24px',
              padding: '16px',
              borderRadius: '14px',
              backgroundColor: '#0f172a',
              border: '1px solid #334155',
              maxWidth: '440px',
              marginInline: 'auto',
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
              textAlign: 'left',
            }}
          >
            <MapPin size={22} color={nearestHelp ? '#38bdf8' : '#f87171'} style={{ flexShrink: 0 }} />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '11px', fontWeight: 800, color: '#94a3b8', textTransform: 'uppercase' }}>
                {nearestHelp ? 'Next help point' : 'No mapped help points loaded'}
              </div>
              <div style={{ fontSize: '16px', fontWeight: 800, color: '#f8fafc', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {nearestHelp
                  ? `${nearestHelp.name} · ${formatShortDistance(nearestHelp.distanceMeters)}`
                  : 'Emergency: Call 112'}
              </div>
              {nearestHelp && (nearestHelp.confirmationStatus === 'unconfirmed' || nearestHelp.isEmergency) && (
                <div style={{ fontSize: '11px', color: nearestHelp.isEmergency ? '#6ee7b7' : '#fde68a', marginTop: '2px' }}>
                  {nearestHelp.isEmergency ? 'OSM emergency=yes · ' : ''}
                  {nearestHelp.confirmationStatus === 'unconfirmed' ? 'Hours/phone unconfirmed — call 112 in emergency' : 'Confirm hours before arrival'}
                </div>
              )}
            </div>
          </div>

          {currentManeuver?.instruction && (
            <div style={{ marginTop: '14px', fontSize: '14px', color: '#a7f3d0', maxWidth: '440px', marginInline: 'auto' }}>
              Next: {currentManeuver.instruction}
            </div>
          )}
        </div>

        {/* Single-thumb bottom bar (>= 52px tall touch targets) */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px', maxWidth: '520px', width: '100%', marginInline: 'auto' }}>
          <a
            href="tel:112"
            data-testid="night-hud-sos-112"
            style={{
              minHeight: '56px',
              borderRadius: '14px',
              backgroundColor: '#dc2626',
              color: '#ffffff',
              fontWeight: 900,
              fontSize: '14px',
              textDecoration: 'none',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '2px',
            }}
          >
            <PhoneCall size={18} />
            <span>SOS 112</span>
          </a>

          <button
            type="button"
            data-testid="night-hud-sos-tools"
            onClick={() => {
              setIsNightHud(false);
              onOpenSos?.();
            }}
            style={{
              minHeight: '56px',
              borderRadius: '14px',
              backgroundColor: '#18181b',
              border: '1.5px solid #52525b',
              color: '#f8fafc',
              fontWeight: 800,
              fontSize: '13px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '2px',
              cursor: 'pointer',
            }}
          >
            <Siren size={18} color="#f59e0b" />
            <span>SOS Tools</span>
          </button>

          <button
            type="button"
            data-testid="night-hud-share-live"
            onClick={() => {
              setIsNightHud(false);
              onOpenShareLive?.();
            }}
            style={{
              minHeight: '56px',
              borderRadius: '14px',
              backgroundColor: '#18181b',
              border: '1.5px solid #52525b',
              color: '#f8fafc',
              fontWeight: 800,
              fontSize: '13px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '2px',
              cursor: 'pointer',
            }}
          >
            <Share2 size={18} color="#38bdf8" />
            <span>Share Live</span>
          </button>
        </div>
      </div>
    );
    return typeof document !== 'undefined' ? createPortal(hudOverlay, document.body) : hudOverlay;
  }

  return (
    <div className="gmaps-nav-overlay" style={{ pointerEvents: 'none' }}>
      {/* Top Navigation HUD Card (Google Maps Style Green Header) */}
      <div
        className="gmaps-nav-top-banner"
        style={{
          pointerEvents: 'auto',
          position: 'absolute',
          top: '16px',
          left: '50%',
          transform: 'translateX(-50%)',
          width: '94%',
          maxWidth: '560px',
          backgroundColor: '#064e3b',
          borderRadius: '16px',
          boxShadow: '0 12px 36px rgba(0, 0, 0, 0.65)',
          border: '1.5px solid #10b981',
          color: '#ffffff',
          overflow: 'hidden',
          zIndex: 3000,
          animation: 'slideDown 0.25s cubic-bezier(0.16, 1, 0.3, 1)'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'stretch' }}>
          {/* Left: Big Maneuver Icon */}
          <div
            style={{
              backgroundColor: currentManeuver.isRecommended ? '#059669' : '#dc2626',
              padding: '16px 18px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              minWidth: '78px',
              borderRight: '1px solid rgba(255,255,255,0.15)'
            }}
          >
            {getManeuverIcon(currentManeuver)}
            <span style={{ fontSize: '11px', fontWeight: 800, marginTop: '4px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              {currentManeuver.distanceMeters > 0 ? `${currentManeuver.distanceMeters}m` : 'Arrived'}
            </span>
          </div>

          {/* Center: Turn Instructions & Road Name */}
          <div style={{ flex: 1, padding: '12px 16px', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
            <div style={{ fontSize: '16px', fontWeight: 800, lineHeight: 1.25, letterSpacing: '-0.01em' }}>
              {currentManeuver.instruction}
            </div>
            <div style={{ fontSize: '12px', color: '#a7f3d0', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span>{currentManeuver.roadName}</span>
              {currentManeuver.warningAlert && (
                <span data-testid="hud-warning" style={{ fontSize: '10px', padding: '1px 5px', borderRadius: '4px', backgroundColor: 'rgba(245,158,11,0.25)', color: '#fde68a' }}>
                  ⚠️ {currentManeuver.warningAlert}
                </span>
              )}
            </div>

            {/* Next step teaser */}
            {nextManeuver && (
              <div style={{ fontSize: '11px', color: '#6ee7b7', marginTop: '4px', opacity: 0.85 }}>
                Then: {nextManeuver.instruction}
              </div>
            )}
          </div>

          {/* Right: Close Navigation Button */}
          <div style={{ padding: '10px 12px', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', justifyContent: 'flex-start' }}>
            <button
              onClick={onExitNavigation}
              className="btn-civic"
              style={{
                backgroundColor: 'rgba(0, 0, 0, 0.3)',
                color: '#ffffff',
                border: 'none',
                width: '32px',
                height: '32px',
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer'
              }}
              title="Exit Turn-by-Turn Navigation"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Night Safety Status Banner */}
        <div
          style={{
            backgroundColor: currentManeuver.isRecommended ? 'rgba(5, 150, 105, 0.4)' : 'rgba(220, 38, 38, 0.85)',
            padding: '5px 14px',
            fontSize: '11px',
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderTop: '1px solid rgba(255,255,255,0.12)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            {currentManeuver.isRecommended ? (
              <>
                <ShieldCheck size={14} color="#34d399" />
                <span style={{ color: '#d1fae5' }}>
                  {(route.litCoveragePct ?? 0) >= 50
                    ? `Mapped Lit Data (${Math.round(route.litCoveragePct ?? 0)}% known)`
                    : 'Primary Route • Lighting mostly unmapped'}
                </span>
              </>
            ) : (
              <>
                <AlertTriangle size={14} color="#fef08a" />
                <span style={{ color: '#ffffff' }}>{currentManeuver.warningAlert || '⚠️ Not Recommended at Night (Unlit Cut)'}</span>
              </>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {FEATURES.nightHud && (
              <button
                type="button"
                data-testid="toggle-night-hud-btn"
                onClick={() => setIsNightHud(true)}
                style={{
                  backgroundColor: 'rgba(0,0,0,0.35)',
                  color: '#fde68a',
                  border: '1px solid rgba(253,230,138,0.4)',
                  borderRadius: '999px',
                  padding: '3px 8px',
                  fontSize: '10px',
                  fontWeight: 800,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
                title="Switch to Low-Power Night-Walk HUD"
              >
                <Moon size={11} /> Night HUD
              </button>
            )}
            <span style={{ opacity: 0.8 }}>Turn {activeManeuverIndex + 1} of {maneuvers.length}</span>
          </div>
        </div>
        {FEATURES.nightHud && battery.supported && battery.isLow && battery.charging !== true && !lowBatteryDismissed && (
          <div
            data-testid="low-battery-night-prompt"
            role="note"
            style={{
              backgroundColor: 'rgba(180, 83, 9, 0.92)',
              padding: '6px 14px',
              fontSize: '11px',
              fontWeight: 700,
              color: '#fef3c7',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              borderTop: '1px solid rgba(255,255,255,0.18)',
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <BatteryLow size={14} /> Battery {Math.round((battery.level ?? 0) * 100)}% — try Night HUD to save screen power
            </span>
            <span style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
              <button
                type="button"
                onClick={() => setIsNightHud(true)}
                style={{ backgroundColor: '#f59e0b', color: '#111827', border: 'none', borderRadius: '6px', padding: '3px 8px', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
              >
                Enable
              </button>
              <button
                type="button"
                onClick={() => setLowBatteryDismissed(true)}
                style={{ backgroundColor: 'transparent', color: '#fef3c7', border: '1px solid rgba(254,243,199,0.5)', borderRadius: '6px', padding: '3px 8px', fontSize: '11px', cursor: 'pointer' }}
              >
                Later
              </button>
            </span>
          </div>
        )}
      </div>

      {/* Floating Action Controls on Right Side (Recenter & Voice) */}
      <div
        style={{
          pointerEvents: 'auto',
          position: 'absolute',
          right: '16px',
          top: '140px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
          zIndex: 3000
        }}
      >
        <button
          onClick={onRecenterCloseUp}
          className="btn-civic"
          style={{
            width: '42px',
            height: '42px',
            borderRadius: '50%',
            backgroundColor: 'rgba(15, 23, 42, 0.92)',
            backdropFilter: 'blur(8px)',
            border: '1.5px solid #10b981',
            color: '#10b981',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 4px 16px rgba(0,0,0,0.5)',
            cursor: 'pointer'
          }}
          title="Recenter Close-Up Navigation View (Zoom 17.5)"
        >
          <Crosshair size={20} />
        </button>

        <button
          onClick={() => setIsVoiceEnabled(!isVoiceEnabled)}
          className="btn-civic"
          style={{
            width: '42px',
            height: '42px',
            borderRadius: '50%',
            backgroundColor: isVoiceEnabled ? '#10b981' : 'rgba(15, 23, 42, 0.92)',
            backdropFilter: 'blur(8px)',
            border: '1.5px solid #10b981',
            color: isVoiceEnabled ? '#ffffff' : '#94a3b8',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 4px 16px rgba(0,0,0,0.5)',
            cursor: 'pointer'
          }}
          title={isVoiceEnabled ? "Mute Voice Guidance" : "Enable Voice Guidance"}
        >
          {isVoiceEnabled ? <Volume2 size={20} /> : <VolumeX size={20} />}
        </button>
      </div>

      {/* Bottom Navigation Control Bar (Google Maps Style) */}
      <div
        className="gmaps-nav-bottom-bar"
        style={{
          pointerEvents: 'auto',
          position: 'absolute',
          bottom: '24px',
          left: '50%',
          transform: 'translateX(-50%)',
          width: '94%',
          maxWidth: '560px',
          backgroundColor: 'rgba(15, 23, 42, 0.96)',
          backdropFilter: 'blur(12px)',
          borderRadius: '16px',
          border: '1px solid rgba(255,255,255,0.15)',
          boxShadow: '0 12px 40px rgba(0, 0, 0, 0.75)',
          padding: '14px 20px',
          zIndex: 3000,
          color: '#ffffff'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          {/* ETA & Distance */}
          <div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px' }}>
              <span style={{ fontSize: '24px', fontWeight: 900, color: '#10b981', letterSpacing: '-0.02em' }}>
                {route.durationMinutes} min
              </span>
              <span style={{ fontSize: '13px', color: '#94a3b8', fontWeight: 600 }}>
                {(route.distanceMeters / 1000).toFixed(1)} km
              </span>
            </div>
            <div style={{ fontSize: '12px', color: '#cbd5e1', display: 'flex', alignItems: 'center', gap: '6px', marginTop: '2px' }}>
              <span>ETA {arrivalTime}</span>
              <span>·</span>
              <span style={{ display: 'flex', alignItems: 'center', gap: '4px', textTransform: 'capitalize' }}>
                {getProfileIcon()} {travelProfile.replace('_', ' ')}
              </span>
            </div>
          </div>

          {/* Step through & Simulation Controls */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              onClick={() => onSelectManeuver(Math.max(0, activeManeuverIndex - 1))}
              disabled={activeManeuverIndex === 0}
              className="btn-civic"
              style={{
                padding: '8px',
                borderRadius: '8px',
                backgroundColor: 'rgba(255,255,255,0.08)',
                color: activeManeuverIndex === 0 ? '#475569' : '#ffffff',
                border: 'none',
                cursor: activeManeuverIndex === 0 ? 'not-allowed' : 'pointer'
              }}
              title="Previous Turn"
            >
              <ChevronLeft size={18} />
            </button>

            <button
              onClick={onToggleSimulation}
              className="btn-civic"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 14px',
                borderRadius: '8px',
                backgroundColor: isSimulating ? '#ef4444' : '#10b981',
                color: '#ffffff',
                border: 'none',
                fontWeight: 700,
                fontSize: '12px',
                cursor: 'pointer'
              }}
              title={isSimulating ? "Pause Navigation Simulation" : "Start Live Turn Simulation"}
            >
              {isSimulating ? <Pause size={14} /> : <Play size={14} />}
              <span>{isSimulating ? 'Pause' : 'Drive'}</span>
            </button>

            <button
              onClick={() => onSelectManeuver(Math.min(maneuvers.length - 1, activeManeuverIndex + 1))}
              disabled={activeManeuverIndex >= maneuvers.length - 1}
              className="btn-civic"
              style={{
                padding: '8px',
                borderRadius: '8px',
                backgroundColor: 'rgba(255,255,255,0.08)',
                color: activeManeuverIndex >= maneuvers.length - 1 ? '#475569' : '#ffffff',
                border: 'none',
                cursor: activeManeuverIndex >= maneuvers.length - 1 ? 'not-allowed' : 'pointer'
              }}
              title="Next Turn"
            >
              <ChevronRight size={18} />
            </button>
          </div>
        </div>

        {/* Progress Bar through turns */}
        <div style={{ marginTop: '10px', height: '4px', backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: '2px', overflow: 'hidden' }}>
          <div
            style={{
              height: '100%',
              backgroundColor: currentManeuver.isRecommended ? '#10b981' : '#ef4444',
              width: `${((activeManeuverIndex + 1) / maneuvers.length) * 100}%`,
              transition: 'width 0.25s ease'
            }}
          />
        </div>
      </div>
    </div>
  );
};
