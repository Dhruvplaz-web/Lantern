import React, { useState, useMemo } from 'react';
import { useLiveShelters, computeHavenDistanceMeters, isEligibleSafetyShelter, isOpenPlaceNearby } from '../../services/liveShelterService';
import { SafeHaven, SafeHavenType, AppLanguage, RouteOption } from '../../types/routing';
import { analyzeRouteShelters } from '../../services/corridorShelterEngine';
import { extractDirectPhoneNumber } from '../../services/directActionService';
import { useMovementThresholdCoords } from '../../utils/movementThreshold';
import { LifeBuoy, Navigation, ShieldCheck, Home, Pill, HeartPulse, Shield, ChevronRight, CheckCircle2, Phone } from 'lucide-react';

interface Props {
  currentCoordinates: [number, number];
  activeRoute?: RouteOption;
  onLockSafeHaven: (haven: SafeHaven) => void;
  onOpenSheltersModal?: () => void;
  currentLanguage?: AppLanguage;
  isGpsDenied?: boolean;
}

export const QuickSafeHavenButton: React.FC<Props> = ({
  currentCoordinates,
  activeRoute,
  onLockSafeHaven,
  onOpenSheltersModal,
  currentLanguage = 'en',
  isGpsDenied = false
}) => {
  const anchoredCoords = useMovementThresholdCoords(currentCoordinates, 500);
  const { havens: liveHavens, isLiveOverpass, overpassLimited } = useLiveShelters(anchoredCoords);
  const [divertSuccess, setDivertSuccess] = useState(false);

  const eligibleHavens = useMemo(() => {
    return (liveHavens || []).filter(isEligibleSafetyShelter);
  }, [liveHavens]);

  const sortedHavens = useMemo(() => {
    return eligibleHavens
      .map((h) => {
        const d = computeHavenDistanceMeters(h, anchoredCoords);
        return {
          haven: h,
          distanceMeters: d !== null ? Math.round(d) : (typeof h.distanceMeters === 'number' ? Math.round(h.distanceMeters) : Number.MAX_SAFE_INTEGER)
        };
      })
      .sort((a, b) => a.distanceMeters - b.distanceMeters);
  }, [eligibleHavens, anchoredCoords[0], anchoredCoords[1]]);

  // If activeRoute is available, find closest eligible shelter along active route corridor; else closest overall
  const getTargetHaven = (): { haven: SafeHaven | null; distanceMeters: number; isOnCorridor: boolean } => {
    if (!sortedHavens || sortedHavens.length === 0) {
      return {
        haven: null,
        distanceMeters: 0,
        isOnCorridor: false
      };
    }

    if (activeRoute && activeRoute.coordinates && activeRoute.coordinates.length > 1) {
      const metrics = analyzeRouteShelters(activeRoute.coordinates, eligibleHavens);
      if (metrics.closestShelter) {
        return {
          haven: metrics.closestShelter.haven,
          distanceMeters: metrics.closestShelter.detourMeters,
          isOnCorridor: metrics.closestShelter.isDirectCorridor
        };
      }
    }

    return {
      haven: sortedHavens[0].haven,
      distanceMeters: sortedHavens[0].distanceMeters,
      isOnCorridor: false
    };
  };

  const { haven: closestHaven, distanceMeters, isOnCorridor } = getTargetHaven();
  const additionalNearby = useMemo(() => {
    if (!closestHaven) return [];
    return sortedHavens.filter((item) => item.haven.id !== closestHaven.id).slice(0, 4);
  }, [sortedHavens, closestHaven?.id]);

  // Separate list: pharmacies & fuel stations with SOURCED 24-hour opening (not safety shelters)
  const openPlacesNearby = useMemo(() => {
    return (liveHavens || [])
      .filter(isOpenPlaceNearby)
      .map((h) => {
        const d = computeHavenDistanceMeters(h, anchoredCoords);
        return {
          haven: h,
          distanceMeters: d !== null ? Math.round(d) : (typeof h.distanceMeters === 'number' ? Math.round(h.distanceMeters) : Number.MAX_SAFE_INTEGER)
        };
      })
      .sort((a, b) => a.distanceMeters - b.distanceMeters)
      .slice(0, 5);
  }, [liveHavens, anchoredCoords[0], anchoredCoords[1]]);

  if (!closestHaven) {
    return (
      <div
        style={{
          backgroundColor: 'rgba(239, 68, 68, 0.10)',
          border: '1px solid rgba(239, 68, 68, 0.35)',
          borderRadius: 'var(--radius-lg, 12px)',
          padding: '12px 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px'
        }}
      >
        <div style={{ fontSize: '12px', fontWeight: 700, color: '#fecaca' }}>
          No indexed shelters nearby. Call 112
        </div>
        <a
          href="tel:112"
          style={{
            padding: '6px 12px',
            borderRadius: '8px',
            backgroundColor: 'rgba(239, 68, 68, 0.25)',
            border: '1px solid rgba(239, 68, 68, 0.5)',
            color: '#fff',
            fontSize: '11px',
            fontWeight: 800,
            textDecoration: 'none',
            whiteSpace: 'nowrap'
          }}
        >
          Call 112
        </a>
      </div>
    );
  }

  const walkingEtaMinutes = Math.max(1, Math.ceil(distanceMeters / 75));

  const getTypeBadge = (type?: SafeHavenType) => {
    switch (type) {
      case 'women_shelter':
      case 'crisis_shelter':
        return { label: "Women's Shelter", color: '#ec4899', icon: <Home size={12} /> };
      case 'helpline_centre':
        return { label: '24/7 Helpline', color: '#ec4899', icon: <Home size={12} /> };
      case 'temple_sanctuary':
      case 'community_sanctuary':
        return { label: '24/7 Temple', color: '#f59e0b', icon: <LifeBuoy size={12} /> };
      case 'supermart_247':
        return { label: '24/7 Supermart', color: '#a855f7', icon: <LifeBuoy size={12} /> };
      case 'police':
        return { label: 'Police Chowki', color: 'var(--haven-blue)', icon: <Shield size={12} /> };
      case 'pharmacy':
      case 'pharmacy_247':
        return { label: '24/7 Pharmacy', color: 'var(--safe-emerald)', icon: <Pill size={12} /> };
      case 'hospital':
        return { label: 'Hospital', color: '#ef4444', icon: <HeartPulse size={12} /> };
      default:
        return { label: 'Safe Haven', color: 'var(--haven-blue)', icon: <LifeBuoy size={12} /> };
    }
  };

  const badgeInfo = getTypeBadge(closestHaven.type);

  return (
    <div
      style={{
        backgroundColor: 'rgba(30, 58, 138, 0.16)',
        border: '1px solid rgba(59, 130, 246, 0.35)',
        borderRadius: 'var(--radius-lg, 12px)',
        padding: '12px 14px',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        transition: 'all 0.2s ease',
        boxShadow: '0 3px 12px rgba(59, 130, 246, 0.12)'
      }}
    >
      {/* Top Row: Title + Trust Badge + View All Link */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <div
            style={{
              width: '28px',
              height: '28px',
              borderRadius: '8px',
              backgroundColor: 'rgba(59, 130, 246, 0.25)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--haven-blue, #60a5fa)',
              flexShrink: 0
            }}
          >
            <LifeBuoy size={16} />
          </div>
          <div>
            <div style={{ fontSize: '12px', fontWeight: 800, color: '#e0f2fe', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span>{currentLanguage === 'mr' ? 'जवळचे सुरक्षित निवारे' : currentLanguage === 'hi' ? 'निकटतम आश्रय' : 'Nearby Shelters & Havens'}</span>
              <span
                style={{
                  fontSize: '9px',
                  fontWeight: 800,
                  backgroundColor: isLiveOverpass ? 'rgba(16, 185, 129, 0.2)' : 'rgba(59, 130, 246, 0.2)',
                  color: isLiveOverpass ? 'var(--safe-emerald, #34d399)' : '#60a5fa',
                  border: `1px solid ${isLiveOverpass ? 'rgba(16, 185, 129, 0.4)' : 'rgba(59, 130, 246, 0.4)'}`,
                  padding: '1px 6px',
                  borderRadius: '9999px'
                }}
              >
                {isLiveOverpass ? 'OSM FALLBACK' : (closestHaven.verifiedBy ? 'VERIFIED' : (closestHaven.sourceLabel || 'OSM & LOCAL'))}
              </span>
            </div>
          </div>
        </div>

        {onOpenSheltersModal && (
          <button
            type="button"
            onClick={onOpenSheltersModal}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--haven-blue, #60a5fa)',
              fontSize: '11px',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '2px',
              padding: '2px 6px',
              borderRadius: '4px',
              transition: 'background-color 0.15s ease'
            }}
            title="Browse all 24/7 verified women shelters, police outposts, and emergency refuges"
          >
            <span>{currentLanguage === 'mr' ? 'सर्व पहा' : currentLanguage === 'hi' ? 'सभी देखें' : 'View All'}</span>
            <ChevronRight size={13} />
          </button>
        )}
      </div>

      {/* Middle Row: Closest Haven Info */}
      <div
        onClick={onOpenSheltersModal || (() => onLockSafeHaven(closestHaven))}
        style={{
          backgroundColor: 'rgba(15, 23, 42, 0.5)',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          borderRadius: '8px',
          padding: '8px 10px',
          cursor: 'pointer',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '8px'
        }}
        title="Click to view all safe shelters or reroute here"
      >
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '2px' }}>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '3px',
                fontSize: '9px',
                fontWeight: 700,
                color: badgeInfo.color,
                backgroundColor: 'rgba(255, 255, 255, 0.05)',
                padding: '1px 5px',
                borderRadius: '4px'
              }}
            >
              {badgeInfo.icon}
              {badgeInfo.label}
            </span>
            {isOnCorridor && (
              <span
                style={{
                  fontSize: '9px',
                  fontWeight: 800,
                  color: 'var(--safe-emerald, #34d399)',
                  backgroundColor: 'rgba(16, 185, 129, 0.15)',
                  padding: '1px 5px',
                  borderRadius: '4px'
                }}
              >
                🟢 On Corridor
              </span>
            )}
            <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
              {currentLanguage === 'mr' ? 'जवळचे' : currentLanguage === 'hi' ? 'निकटतम' : 'Nearest'} · ~{walkingEtaMinutes} {currentLanguage === 'mr' ? 'मि. चालणे' : currentLanguage === 'hi' ? 'मिनट पैदल' : 'min walk'}
            </span>
          </div>
          <div
            style={{
              fontSize: '12px',
              fontWeight: 700,
              color: '#ffffff',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis'
            }}
          >
            {closestHaven.name}
          </div>
          <div
            style={{
              fontSize: '10px',
              color: 'var(--text-secondary, #94a3b8)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis'
            }}
          >
            {closestHaven.address}
          </div>
        </div>

        <div style={{ textAlign: 'right', flexShrink: 0 }}>
          <div className="mono-num" style={{ fontSize: '13px', fontWeight: 800, color: 'var(--accent-amber, #f59e0b)' }}>
            {distanceMeters < 1000 ? `${distanceMeters}m` : `${(distanceMeters / 1000).toFixed(1)}km`}
          </div>
          <div style={{ fontSize: '9px', color: closestHaven.confirmationStatus === 'unconfirmed' ? '#fbbf24' : closestHaven.hoursConfidence === 'verified_24_7' || closestHaven.is24x7 ? 'var(--safe-emerald, #34d399)' : '#94a3b8', fontWeight: 700 }}>
            {closestHaven.confirmationStatus === 'unconfirmed'
              ? 'Unconfirmed'
              : closestHaven.hoursConfidence === 'verified_24_7' || closestHaven.is24x7
                ? '24/7 OPEN'
                : (closestHaven.verifiedBy || closestHaven.sourceLabel || 'OpenStreetMap')}
          </div>
        </div>
      </div>

      {/* Warning if nearest shelter > 3 km away */}
      {distanceMeters > 3000 && (
        <div
          style={{
            fontSize: '10px',
            color: '#fecaca',
            backgroundColor: 'rgba(239, 68, 68, 0.14)',
            border: '1px solid rgba(239, 68, 68, 0.4)',
            borderRadius: '6px',
            padding: '6px 8px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px'
          }}
        >
          <span>Nearest shelter is over 3 km away ({(distanceMeters / 1000).toFixed(1)} km) — local data may be incomplete. Call 112 in an emergency.</span>
          <a
            href="tel:112"
            style={{
              padding: '3px 8px',
              borderRadius: '4px',
              backgroundColor: 'rgba(239, 68, 68, 0.35)',
              border: '1px solid rgba(239, 68, 68, 0.65)',
              color: '#fff',
              fontSize: '10px',
              fontWeight: 800,
              textDecoration: 'none',
              whiteSpace: 'nowrap'
            }}
          >
            Call 112
          </a>
        </div>
      )}

      {/* Status notices (GPS / Overpass) */}
      {(isGpsDenied || overpassLimited) && (
        <div style={{ fontSize: '10px', color: '#cbd5e1', backgroundColor: 'rgba(15, 23, 42, 0.55)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '6px', padding: '4px 8px' }}>
          {isGpsDenied ? 'GPS denied — sorted near selected start location. ' : ''}
          {overpassLimited ? 'Live OSM fallback rate-limited — showing cached & backend OpenStreetMap / local records.' : ''}
        </div>
      )}

      {/* Additional Nearby Shelters (sorted by distance) */}
      {additionalNearby.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
          <div style={{ fontSize: '10px', fontWeight: 700, color: '#93c5fd', display: 'flex', justifyContent: 'space-between' }}>
            <span>More Nearby Shelters ({sortedHavens.length} indexed)</span>
          </div>
          {additionalNearby.map(({ haven, distanceMeters: d }) => {
            const b = getTypeBadge(haven.type);
            const directPhone = extractDirectPhoneNumber(haven.contact);
            const srcText = haven.verifiedBy
              ? `Verified: ${haven.verifiedBy}`
              : (haven.sourceLabel || (haven.source === 'overpass' || haven.source === 'spatial_store' ? 'OpenStreetMap' : 'Local POI'));
            return (
              <div
                key={haven.id}
                style={{
                  backgroundColor: 'rgba(15, 23, 42, 0.42)',
                  border: '1px solid rgba(255, 255, 255, 0.06)',
                  borderRadius: '6px',
                  padding: '6px 8px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '6px'
                }}
              >
                <div
                  onClick={() => onLockSafeHaven(haven)}
                  style={{ minWidth: 0, flex: 1, cursor: 'pointer' }}
                  title={`Click to reroute to ${haven.name}`}
                >
                  <div style={{ fontSize: '11px', fontWeight: 700, color: '#f1f5f9', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {haven.name}
                  </div>
                  <div style={{ fontSize: '9px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                    <span style={{ color: b.color }}>{b.label}</span>
                    <span>· {d < 1000 ? `${d}m` : `${(d / 1000).toFixed(1)}km`}</span>
                    <span>· {srcText}</span>
                    {haven.confirmationStatus === 'unconfirmed' && (
                      <span style={{ color: '#fbbf24', fontWeight: 700 }}>· Unconfirmed</span>
                    )}
                  </div>
                </div>
                <a
                  href={directPhone ? `tel:${directPhone}` : 'tel:112'}
                  style={{
                    fontSize: '9px',
                    fontWeight: 700,
                    padding: '3px 6px',
                    borderRadius: '4px',
                    textDecoration: 'none',
                    whiteSpace: 'nowrap',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '3px',
                    backgroundColor: directPhone ? 'rgba(59, 130, 246, 0.16)' : 'rgba(239, 68, 68, 0.16)',
                    color: directPhone ? '#93c5fd' : '#fca5a5',
                    border: directPhone ? '1px solid rgba(59, 130, 246, 0.35)' : '1px solid rgba(239, 68, 68, 0.4)'
                  }}
                  title={directPhone ? `Call ${haven.name}: ${directPhone}` : 'No direct number on file — Emergency Line 112'}
                >
                  <Phone size={9} />
                  <span>{directPhone ? `Call` : 'Emergency 112'}</span>
                </a>
              </div>
            );
          })}
        </div>
      )}

      {/* Separate "Open places nearby" (24h sourced pharmacies & fuel stations; NOT safety shelters) */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', paddingTop: '6px', borderTop: '1px solid rgba(255, 255, 255, 0.08)' }}>
        <div style={{ fontSize: '10px', fontWeight: 700, color: '#34d399', display: 'flex', justifyContent: 'space-between' }}>
          <span>Open places nearby (24h sourced · not shelters)</span>
        </div>
        {openPlacesNearby.length === 0 ? (
          <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
            No sourced 24-hour pharmacies or fuel stations indexed nearby.
          </div>
        ) : (
          openPlacesNearby.map(({ haven, distanceMeters: d }) => (
            <div
              key={haven.id}
              onClick={() => onLockSafeHaven(haven)}
              style={{
                backgroundColor: 'rgba(15, 23, 42, 0.42)',
                border: '1px solid rgba(16, 185, 129, 0.16)',
                borderRadius: '6px',
                padding: '5px 8px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '6px'
              }}
              title={`Sourced 24h open place: ${haven.name}`}
            >
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: '11px', fontWeight: 700, color: '#ecfdf5', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {haven.name}
                </div>
                <div style={{ fontSize: '9px', color: 'var(--text-muted)' }}>
                  {haven.timing} · Source: {haven.sourceLabel || 'OpenStreetMap'}
                </div>
              </div>
              <span className="mono-num" style={{ fontSize: '10px', fontWeight: 700, color: '#34d399', whiteSpace: 'nowrap' }}>
                {d < 1000 ? `${d}m` : `${(d / 1000).toFixed(1)}km`}
              </span>
            </div>
          ))
        )}
      </div>

      {/* IDEA 4: 1-Tap Emergency Shelter Divert Confirmation Toast */}
      {divertSuccess && (
        <div style={{
          padding: '6px 10px',
          borderRadius: '6px',
          backgroundColor: 'rgba(16, 185, 129, 0.2)',
          border: '1px solid rgba(16, 185, 129, 0.4)',
          color: '#6ee7b7',
          fontSize: '11px',
          fontWeight: 700,
          display: 'flex',
          alignItems: 'center',
          gap: '6px'
        }}>
          <CheckCircle2 size={14} color="var(--safe-emerald)" />
          <span>⚡ Diverted to {closestHaven.name}. WhatsApp opened — tap Send to alert your guardian.</span>
        </div>
      )}

      {/* Action Buttons: Browse Shelters + 1-Tap Emergency Divert */}
      <div style={{ display: 'grid', gridTemplateColumns: onOpenSheltersModal ? '1fr 1.3fr' : '1fr', gap: '8px' }}>
        {onOpenSheltersModal && (
          <button
            type="button"
            onClick={onOpenSheltersModal}
            className="btn-civic"
            style={{
              padding: '6px 8px',
              fontSize: '11px',
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '5px',
              backgroundColor: 'rgba(59, 130, 246, 0.15)',
              border: '1px solid rgba(59, 130, 246, 0.4)',
              color: '#93c5fd',
              borderRadius: '6px',
              cursor: 'pointer'
            }}
          >
            <ShieldCheck size={13} />
            <span>{currentLanguage === 'mr' ? 'निवारे शोधा' : currentLanguage === 'hi' ? 'आश्रय खोजें' : 'Browse'}</span>
          </button>
        )}

        {/* IDEA 4: 1-Tap Emergency Shelter Divert Button */}
        <button
          type="button"
          onClick={() => {
            onLockSafeHaven(closestHaven);
            setDivertSuccess(true);

            let guardianDigits = '';
            try {
              const raw = localStorage.getItem('surakshit_trusted_guardians');
              const parsed = raw ? JSON.parse(raw) : [];
              const firstPhone = Array.isArray(parsed) && parsed[0]?.phone ? String(parsed[0].phone) : '';
              const digits = firstPhone.replace(/\D/g, '');
              if (digits.length >= 10) {
                guardianDigits = digits.length === 10 ? `91${digits}` : digits;
              }
            } catch {
              guardianDigits = '';
            }

            const openWhatsAppWithLocation = (locationLine: string) => {
              const msg = `🚨 *SURAKSHITPATH EMERGENCY SHELTER DIVERT*\nI am diverting immediately to a verified refuge:\n\n🏢 *${closestHaven.name}*\n📍 ${closestHaven.address}\n⏱️ Distance: ${distanceMeters}m (~${walkingEtaMinutes} min walk)\n🌐 ${locationLine}\n\nEmergency Helpline: 112 (National Emergency Support)`;
              const waBase = guardianDigits ? `https://wa.me/${guardianDigits}` : 'https://wa.me/';
              window.open(`${waBase}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
            };

            if (typeof navigator !== 'undefined' && navigator.geolocation) {
              navigator.geolocation.getCurrentPosition(
                (pos) => {
                  const timeStr = new Date(pos.timestamp || Date.now()).toLocaleTimeString();
                  openWhatsAppWithLocation(
                    `One-time location (not live, at ${timeStr}): https://maps.google.com/?q=${pos.coords.latitude.toFixed(5)},${pos.coords.longitude.toFixed(5)}`
                  );
                },
                () => {
                  openWhatsAppWithLocation('One-time location (not live): location unavailable');
                },
                { enableHighAccuracy: true, timeout: 4000, maximumAge: 0 }
              );
            } else {
              openWhatsAppWithLocation('One-time location (not live): location unavailable');
            }

            try {
              if ('speechSynthesis' in window) {
                const u = new SpeechSynthesisUtterance(`Emergency haven divert engaged. Rerouting to ${closestHaven.name}.`);
                u.lang = 'en-IN';
                window.speechSynthesis.speak(u);
              }
            } catch (_) { }
            setTimeout(() => setDivertSuccess(false), 5000);
          }}
          className="gmaps-start-btn"
          style={{
            padding: '6px 10px',
            fontSize: '11px',
            fontWeight: 800,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            backgroundColor: '#dc2626',
            backgroundImage: 'linear-gradient(135deg, #dc2626, #b91c1c)',
            color: '#ffffff',
            borderRadius: '6px',
            cursor: 'pointer',
            boxShadow: '0 2px 8px rgba(220, 38, 38, 0.4)'
          }}
          title={`1-Tap Emergency Divert to ${closestHaven.name} & open WhatsApp`}
        >
          <Navigation size={12} />
          <span>{currentLanguage === 'mr' ? '⚡ आपत्कालीन निवारा व व्हॉट्सॲप' : currentLanguage === 'hi' ? '⚡ आपातकालीन आश्रय व WhatsApp' : '⚡ 1-Tap Divert & Alert'}</span>
        </button>
      </div>
      {/* OpenStreetMap Attribution */}
      <div style={{ fontSize: '9px', color: 'var(--text-muted)' }}>
        Shelter data © OpenStreetMap contributors (ODbL) &amp; public directories.
      </div>
    </div>
  );
};

export default QuickSafeHavenButton;

