import React, { useState, useEffect, useMemo } from 'react';
import { useLiveShelters, isEligibleSafetyShelter, isOpenPlaceNearby } from '../../services/liveShelterService';
import { SafeHaven, SafeHavenType, RouteOption } from '../../types/routing';
import { getMinDistanceToRoute } from '../../services/corridorShelterEngine';
import { extractDirectPhoneNumber } from '../../services/directActionService';
import { useMovementThresholdCoords } from '../../utils/movementThreshold';
import {
  ShieldCheck,
  LifeBuoy,
  X,
  Phone,
  Navigation,
  Search,
  Building,
  HeartPulse,
  Pill,
  Shield,
  Home,
  MapPin,
  Sparkles
} from 'lucide-react';

export type FilterCategory =
  | 'on_route'
  | 'all'
  | 'hospital'
  | 'temple'
  | 'police'
  | 'helpline'
  | 'supermart'
  | 'pharmacy'
  | 'open_places';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  currentCoordinates: [number, number];
  activeRoute?: RouteOption;
  onLockSafeHaven: (haven: SafeHaven) => void;
  onViewOnMap?: (coordinates: [number, number]) => void;
  initialCategory?: FilterCategory;
  isGpsDenied?: boolean;
}

export const SafeSheltersModal: React.FC<Props> = ({
  isOpen,
  onClose,
  currentCoordinates,
  activeRoute,
  onLockSafeHaven,
  onViewOnMap,
  initialCategory = 'all',
  isGpsDenied = false
}) => {
  const [activeFilter, setActiveFilter] = useState<FilterCategory>(initialCategory);
  const [searchQuery, setSearchQuery] = useState('');

  // Sync activeFilter when initialCategory changes or modal opens
  useEffect(() => {
    setActiveFilter(initialCategory || 'all');
  }, [initialCategory, isOpen]);

  // Handle ESC key to dismiss modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    if (isOpen) {
      window.addEventListener('keydown', handleKeyDown);
      document.body.style.overflow = 'hidden';
    }
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = 'auto';
    };
  }, [isOpen, onClose]);

  const anchoredCoords = useMovementThresholdCoords(currentCoordinates, 500);
  const { havens: liveHavens, isLoading, isLiveOverpass, overpassLimited } = useLiveShelters(anchoredCoords);

  const isOpenPlacesMode = activeFilter === 'open_places' || activeFilter === 'pharmacy' || activeFilter === 'supermart';
  const openPlacesCount = useMemo(() => liveHavens.filter(isOpenPlaceNearby).length, [liveHavens]);

  // Compute live distance for either safety shelters OR separate 24h open places list
  const havensWithDistance = useMemo(() => {
    const pool = isOpenPlacesMode
      ? liveHavens.filter(isOpenPlaceNearby)
      : liveHavens.filter(isEligibleSafetyShelter);

    return pool.map(haven => {
      let distanceMeters: number;
      if (haven.coordinates) {
        const dLat = (haven.coordinates[0] - anchoredCoords[0]) * 111000;
        const dLng = (haven.coordinates[1] - anchoredCoords[1]) * 105000;
        distanceMeters = Math.round(Math.sqrt(dLat * dLat + dLng * dLng));
      } else {
        distanceMeters = typeof haven.distanceMeters === 'number' ? haven.distanceMeters : Number.MAX_SAFE_INTEGER;
      }

      const routeDetourMeters = haven.coordinates && activeRoute && activeRoute.coordinates.length > 0
        ? getMinDistanceToRoute(haven.coordinates, activeRoute.coordinates)
        : undefined;

      const isOnRoute = routeDetourMeters !== undefined && routeDetourMeters <= 500;
      const isNearbyRoute = routeDetourMeters !== undefined && routeDetourMeters <= 1200;

      return {
        ...haven,
        distanceMeters,
        routeDetourMeters,
        isOnRoute,
        isNearbyRoute
      };
    }).sort((a, b) => {
      if (activeFilter === 'hospital') {
        const emDiff = (b.isEmergency ? 1 : 0) - (a.isEmergency ? 1 : 0);
        if (emDiff !== 0) return emDiff;
      }
      if (activeFilter === 'on_route' && a.routeDetourMeters !== undefined && b.routeDetourMeters !== undefined) {
        return a.routeDetourMeters - b.routeDetourMeters;
      }
      return a.distanceMeters - b.distanceMeters;
    });
  }, [liveHavens, currentCoordinates, activeRoute, activeFilter]);

  // Closest shelter for quick 1-click hero action
  const closestHaven = havensWithDistance[0];

  // Filtered havens based on active tab and search query
  const filteredHavens = useMemo(() => {
    return havensWithDistance.filter(haven => {
      // Category filter
      let matchesCategory = true;
      if (activeFilter === 'on_route') {
        matchesCategory = Boolean(haven.isNearbyRoute || haven.isOnRoute);
      } else if (activeFilter === 'hospital') {
        matchesCategory = haven.type === 'hospital';
      } else if (activeFilter === 'police') {
        matchesCategory = haven.type === 'police';
      } else if (activeFilter === 'helpline') {
        matchesCategory = haven.type === 'helpline_centre' || haven.type === 'women_shelter' || haven.type === 'crisis_shelter';
      } else if (activeFilter === 'open_places' || activeFilter === 'supermart' || activeFilter === 'pharmacy') {
        matchesCategory = isOpenPlaceNearby(haven);
      }

      // Search query filter
      const matchesSearch =
        searchQuery.trim() === '' ||
        haven.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        haven.address.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (haven.verifiedBy && haven.verifiedBy.toLowerCase().includes(searchQuery.toLowerCase()));

      return matchesCategory && matchesSearch;
    });
  }, [havensWithDistance, activeFilter, searchQuery]);

  if (!isOpen) return null;

  const getTypeIcon = (type: SafeHavenType) => {
    switch (type) {
      case 'women_shelter':
      case 'crisis_shelter':
        return <Home size={16} color="#ec4899" />;
      case 'helpline_centre':
        return <Phone size={16} color="#ec4899" />;
      case 'police':
        return <Shield size={16} color="var(--haven-blue)" />;
      case 'pharmacy_247':
        return <Pill size={16} color="var(--safe-emerald)" />;
      case 'hospital':
        return <HeartPulse size={16} color="#ef4444" />;
      case 'temple_sanctuary':
      case 'community_sanctuary':
        return <Sparkles size={16} color="var(--accent-amber)" />;
      case 'supermart_247':
        return <Building size={16} color="#a855f7" />;
      case 'transit_hub':
        return <Building size={16} color="var(--haven-blue)" />;
      default:
        return <LifeBuoy size={16} color="var(--haven-blue)" />;
    }
  };

  const getTypeName = (type: SafeHavenType) => {
    switch (type) {
      case 'women_shelter':
        return "Women's Safe Shelter";
      case 'crisis_shelter':
        return 'Crisis Transit Refuge';
      case 'helpline_centre':
        return '24/7 Helpline Centre';
      case 'police':
        return '24/7 Police Chowki';
      case 'pharmacy_247':
        return '24/7 Guarded Pharmacy';
      case 'hospital':
        return 'Emergency Hospital';
      case 'temple_sanctuary':
        return '24/7 Temple / Sanctuary';
      case 'community_sanctuary':
        return 'Community Sanctuary';
      case 'supermart_247':
        return '24/7 Staffed Supermart';
      case 'transit_hub':
        return 'Guarded Transit Hub';
      default:
        return 'Safe Haven';
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.75)',
        backdropFilter: 'blur(8px)',
        zIndex: 2500,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px'
      }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Verified Safe Shelters and Emergency Havens in Pune"
    >
      <div
        style={{
          width: '100%',
          maxWidth: '680px',
          maxHeight: '90vh',
          backgroundColor: 'var(--surface-elevated, #161a22)',
          border: '1px solid rgba(59, 130, 246, 0.4)',
          borderRadius: '16px',
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.65)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden'
        }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            padding: '18px 24px',
            borderBottom: '1px solid var(--border-subtle, rgba(255, 255, 255, 0.1))',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            backgroundColor: 'rgba(30, 58, 138, 0.15)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                width: '38px',
                height: '38px',
                borderRadius: '10px',
                backgroundColor: 'rgba(59, 130, 246, 0.25)',
                border: '1px solid rgba(59, 130, 246, 0.4)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--haven-blue, #60a5fa)'
              }}
            >
              <LifeBuoy size={22} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#ffffff' }}>
                  Nearby Shelters &amp; Emergency Facilities
                </h2>
                <span
                  style={{
                    fontSize: '10px',
                    fontWeight: 800,
                    backgroundColor: isLiveOverpass ? 'rgba(16, 185, 129, 0.2)' : 'rgba(59, 130, 246, 0.2)',
                    color: isLiveOverpass ? 'var(--safe-emerald, #34d399)' : '#60a5fa',
                    border: `1px solid ${isLiveOverpass ? 'var(--safe-emerald, #34d399)' : 'rgba(59, 130, 246, 0.5)'}`,
                    padding: '2px 8px',
                    borderRadius: '9999px',
                    textTransform: 'uppercase',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px'
                  }}
                >
                  <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: isLiveOverpass ? '#10b981' : '#3b82f6', display: 'inline-block' }} />
                  {isLiveOverpass ? 'LIVE OSM FALLBACK' : 'OSM & LOCAL INDEX'}
                  {isLoading && ' (SYNCING...)'}
                </span>
              </div>
              <p style={{ margin: '2px 0 0', fontSize: '11px', color: 'var(--text-muted, #94a3b8)' }}>
                {liveHavens.length} indexed facilities near your area (OpenStreetMap &amp; local directories)
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--text-muted, #94a3b8)',
              cursor: 'pointer',
              padding: '6px',
              borderRadius: '6px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
            aria-label="Close Shelters Modal"
          >
            <X size={20} />
          </button>
        </div>

        {/* Content Body */}
        <div style={{ padding: '16px 24px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {(isGpsDenied || overpassLimited || (closestHaven && closestHaven.distanceMeters > 3000) || (filteredHavens.length > 0 && filteredHavens.length < 5)) && (
            <div
              style={{
                backgroundColor: closestHaven && closestHaven.distanceMeters > 3000 ? 'rgba(239, 68, 68, 0.14)' : 'rgba(59, 130, 246, 0.12)',
                border: closestHaven && closestHaven.distanceMeters > 3000 ? '1px solid rgba(239, 68, 68, 0.4)' : '1px solid rgba(59, 130, 246, 0.3)',
                borderRadius: '8px',
                padding: '8px 12px',
                fontSize: '11px',
                color: '#cbd5e1',
                display: 'flex',
                flexDirection: 'column',
                gap: '4px'
              }}
            >
              {closestHaven && closestHaven.distanceMeters > 3000 && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', color: '#fecaca', fontWeight: 700 }}>
                  <span>
                    Nearest facility is {(closestHaven.distanceMeters / 1000).toFixed(1)} km away (&gt; 3 km) — local list may be incomplete. Call 112 in an emergency.
                  </span>
                  <a
                    href="tel:112"
                    style={{
                      padding: '4px 10px',
                      borderRadius: '6px',
                      backgroundColor: 'rgba(239, 68, 68, 0.35)',
                      border: '1px solid rgba(239, 68, 68, 0.65)',
                      color: '#fff',
                      fontSize: '11px',
                      fontWeight: 800,
                      textDecoration: 'none',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    Emergency 112
                  </a>
                </div>
              )}
              {isGpsDenied && (
                <div>GPS permission denied — distances are measured from your selected starting point.</div>
              )}
              {overpassLimited && (
                <div>Live OpenStreetMap fallback is temporarily rate-limited — displaying cached &amp; backend records.</div>
              )}
              {filteredHavens.length > 0 && filteredHavens.length < 5 && (
                <div>Showing {filteredHavens.length} indexed facility result{filteredHavens.length === 1 ? '' : 's'} (fewer than 5 found for this filter in the widened search area — coverage may be incomplete).</div>
              )}
            </div>
          )}

          {/* Quick 1-Click Nearest Hero Lock */}
          {closestHaven && (
            <div
              style={{
                backgroundColor: 'rgba(16, 185, 129, 0.12)',
                border: '1px solid rgba(16, 185, 129, 0.4)',
                borderRadius: '12px',
                padding: '14px 16px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '12px',
                boxShadow: '0 4px 16px rgba(16, 185, 129, 0.15)'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: 1, minWidth: '220px' }}>
                <div
                  style={{
                    width: '36px',
                    height: '36px',
                    borderRadius: '50%',
                    backgroundColor: 'rgba(16, 185, 129, 0.25)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'var(--safe-emerald, #34d399)',
                    flexShrink: 0
                  }}
                >
                  <Sparkles size={18} />
                </div>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span style={{ fontSize: '11px', fontWeight: 800, color: 'var(--safe-emerald, #34d399)', textTransform: 'uppercase' }}>
                      ⚡ Nearest Absolute Refuge ({closestHaven.distanceMeters}m)
                    </span>
                    <span style={{ fontSize: '10px', color: 'rgba(255, 255, 255, 0.6)' }}>· ~{Math.ceil(closestHaven.distanceMeters / 80)} min walk</span>
                  </div>
                  <div style={{ fontSize: '13px', fontWeight: 800, color: '#ffffff', marginTop: '2px' }}>
                    {closestHaven.name}
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted, #94a3b8)' }}>
                    {closestHaven.address}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  onLockSafeHaven(closestHaven);
                  onClose();
                }}
                className="btn-civic btn-primary-amber"
                style={{
                  padding: '8px 16px',
                  fontSize: '12px',
                  fontWeight: 800,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  whiteSpace: 'nowrap',
                  boxShadow: '0 4px 12px rgba(245, 158, 11, 0.35)'
                }}
              >
                <Navigation size={13} />
                <span>Instant Route Lock</span>
              </button>
            </div>
          )}

          {/* Search Input */}
          <div style={{ position: 'relative' }}>
            <Search
              size={15}
              style={{
                position: 'absolute',
                left: '12px',
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--text-muted, #94a3b8)'
              }}
            />
            <input
              type="text"
              placeholder="Search shelters by name, landmark, or ward (e.g. Sakhi, Wakad, Kothrud, Apollo)..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              style={{
                width: '100%',
                backgroundColor: 'rgba(0, 0, 0, 0.3)',
                border: '1px solid var(--border-medium, rgba(255, 255, 255, 0.15))',
                borderRadius: '8px',
                padding: '10px 12px 10px 36px',
                color: '#ffffff',
                fontSize: '12px',
                outline: 'none',
                boxSizing: 'border-box'
              }}
            />
          </div>

          {/* Category Filter Chips */}
          <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '2px' }}>
            {[
              ...(activeRoute ? [{
                id: 'on_route',
                label: `⭐ Along Active Route (${havensWithDistance.filter(h => h.isNearbyRoute).length})`
              }] : []),
              { id: 'all', label: `All Safety Shelters (${liveHavens.filter(isEligibleSafetyShelter).length})` },
              { id: 'hospital', label: '🏥 Hospitals' },
              { id: 'police', label: '🛡️ Police Stations' },
              { id: 'helpline', label: "📞 Women's Shelters & One Stop Centres" },
              { id: 'open_places', label: `🏪 Open Places Nearby (24h · ${openPlacesCount})` }
            ].map(cat => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveFilter(cat.id as FilterCategory)}
                style={{
                  padding: '5px 12px',
                  borderRadius: '9999px',
                  fontSize: '11px',
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                  border: activeFilter === cat.id ? '1px solid var(--accent-amber, #fbbf24)' : '1px solid var(--border-subtle, rgba(255, 255, 255, 0.1))',
                  backgroundColor: activeFilter === cat.id ? 'rgba(245, 158, 11, 0.2)' : 'rgba(255, 255, 255, 0.05)',
                  color: activeFilter === cat.id ? 'var(--accent-amber, #fbbf24)' : 'var(--text-secondary, #cbd5e1)',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease'
                }}
              >
                {cat.label}
              </button>
            ))}
          </div>

          {isOpenPlacesMode && (
            <div style={{ fontSize: '11px', color: '#a7f3d0', backgroundColor: 'rgba(16, 185, 129, 0.12)', border: '1px solid rgba(16, 185, 129, 0.3)', borderRadius: '8px', padding: '7px 12px' }}>
              <strong>Open places nearby:</strong> Pharmacies and fuel stations with sourced 24-hour opening are listed here separately — they are not safety shelters.
            </div>
          )}

          {/* Shelter Cards List */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {filteredHavens.length === 0 ? (
              <div
                style={{
                  padding: '32px 16px',
                  textAlign: 'center',
                  color: 'var(--text-muted, #94a3b8)',
                  fontSize: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '12px'
                }}
              >
                <div style={{ fontWeight: 700, color: '#f8fafc', fontSize: '13px' }}>
                  No indexed shelters nearby. Call 112
                </div>
                <a
                  href="tel:112"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '8px 16px',
                    borderRadius: '8px',
                    backgroundColor: 'rgba(239, 68, 68, 0.2)',
                    border: '1px solid rgba(239, 68, 68, 0.5)',
                    color: '#fca5a5',
                    fontWeight: 800,
                    textDecoration: 'none',
                    fontSize: '12px'
                  }}
                >
                  <Phone size={14} />
                  <span>Call Emergency 112</span>
                </a>
              </div>
            ) : (
              filteredHavens.map(haven => {
                const directPhone = extractDirectPhoneNumber(haven.contact);

                return (
                  <div
                    key={haven.id}
                    style={{
                      backgroundColor: 'var(--surface-card, rgba(255, 255, 255, 0.03))',
                      border: '1px solid var(--border-subtle, rgba(255, 255, 255, 0.08))',
                      borderRadius: '10px',
                      padding: '12px 14px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                      transition: 'border-color 0.2s ease'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <div
                          style={{
                            width: '28px',
                            height: '28px',
                            borderRadius: '6px',
                            backgroundColor: 'rgba(255, 255, 255, 0.08)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center'
                          }}
                        >
                          {getTypeIcon(haven.type)}
                        </div>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span style={{ fontSize: '13px', fontWeight: 800, color: '#ffffff' }}>
                              {haven.name}
                            </span>
                            {haven.trustScore && (
                              <span
                                style={{
                                  fontSize: '10px',
                                  fontWeight: 800,
                                  backgroundColor: 'rgba(16, 185, 129, 0.15)',
                                  color: 'var(--safe-emerald, #34d399)',
                                  padding: '1px 6px',
                                  borderRadius: '4px'
                                }}
                              >
                                ⭐ {haven.trustScore}% Trust
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: '10px', color: 'var(--text-muted, #94a3b8)', marginTop: '2px' }}>
                            {getTypeName(haven.type)} · {haven.address}
                          </div>
                        </div>
                      </div>

                      <div style={{ textAlign: 'right', flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '3px' }}>
                        {haven.routeDetourMeters !== undefined && (
                          <span
                            style={{
                              fontSize: '9px',
                              fontWeight: 800,
                              padding: '2px 6px',
                              borderRadius: '4px',
                              backgroundColor: haven.isOnRoute ? 'rgba(16, 185, 129, 0.18)' : haven.isNearbyRoute ? 'rgba(245, 158, 11, 0.18)' : 'rgba(255, 255, 255, 0.05)',
                              color: haven.isOnRoute ? 'var(--safe-emerald, #34d399)' : haven.isNearbyRoute ? 'var(--accent-amber, #fbbf24)' : 'var(--text-muted, #94a3b8)',
                              border: `1px solid ${haven.isOnRoute ? 'var(--safe-emerald, #34d399)' : haven.isNearbyRoute ? 'var(--accent-amber, #fbbf24)' : 'rgba(255, 255, 255, 0.1)'}`,
                              whiteSpace: 'nowrap'
                            }}
                          >
                            {haven.isOnRoute ? `🟢 On Route (${haven.routeDetourMeters}m)` : haven.isNearbyRoute ? `🟡 +${Math.ceil(haven.routeDetourMeters / 75)}m Detour` : `⚪ Off Route`}
                          </span>
                        )}
                        <span
                          className="mono-num"
                          style={{
                            fontSize: '10px',
                            fontWeight: 700,
                            color: haven.distanceMeters < 1000 ? 'var(--safe-emerald, #34d399)' : 'var(--accent-amber, #fbbf24)',
                            backgroundColor: 'rgba(255, 255, 255, 0.05)',
                            padding: '1px 6px',
                            borderRadius: '4px',
                            border: '1px solid var(--border-subtle, rgba(255, 255, 255, 0.1))'
                          }}
                        >
                          {haven.distanceMeters < 1000 ? `${haven.distanceMeters}m from origin` : `${(haven.distanceMeters / 1000).toFixed(1)}km`}
                        </span>
                      </div>
                    </div>

                    {/* Source / Verification and Facilities */}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '10px', color: 'var(--haven-blue, #60a5fa)', flexWrap: 'wrap' }}>
                        <ShieldCheck size={12} />
                        <span>
                          {haven.verifiedBy
                            ? `Verified by: ${haven.verifiedBy}`
                            : `Source: ${haven.sourceLabel || (haven.source === 'overpass' || haven.source === 'spatial_store' ? 'OpenStreetMap' : haven.source || 'Public POI Directory')}`}
                        </span>
                        {haven.confirmationStatus === 'unconfirmed' && (
                          <span
                            style={{
                              fontSize: '9px',
                              fontWeight: 800,
                              padding: '1px 6px',
                              borderRadius: '4px',
                              backgroundColor: 'rgba(245, 158, 11, 0.18)',
                              color: '#fbbf24',
                              border: '1px solid rgba(245, 158, 11, 0.4)'
                            }}
                          >
                            Unconfirmed
                          </span>
                        )}
                        {haven.source === 'mappls' && (
                          <span style={{ fontSize: '9px', color: 'var(--text-muted, #94a3b8)', marginLeft: '4px' }}>
                            · Powered by Mappls (MapmyIndia)
                          </span>
                        )}
                      </div>

                      {haven.facilities && (
                        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                          {haven.facilities.map((fac, i) => (
                            <span
                              key={i}
                              style={{
                                fontSize: '9px',
                                padding: '1px 5px',
                                borderRadius: '3px',
                                backgroundColor: 'rgba(255, 255, 255, 0.06)',
                                color: 'var(--text-secondary, #cbd5e1)'
                              }}
                            >
                              ✓ {fac}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Timing & Actions */}
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        paddingTop: '6px',
                        borderTop: '1px solid rgba(255, 255, 255, 0.05)',
                        marginTop: '2px'
                      }}
                    >
                      <div style={{ fontSize: '10px', color: 'var(--safe-emerald, #34d399)', fontWeight: 600 }}>
                        ● {haven.timing}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        {directPhone ? (
                          <a
                            href={`tel:${directPhone}`}
                            className="btn-civic"
                            style={{
                              padding: '4px 8px',
                              fontSize: '11px',
                              textDecoration: 'none',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '4px',
                              backgroundColor: 'rgba(59, 130, 246, 0.15)',
                              color: '#60a5fa',
                              borderColor: 'rgba(59, 130, 246, 0.4)'
                            }}
                            title={`Call ${haven.name} at ${haven.contact}`}
                          >
                            <Phone size={11} /> Call {directPhone}
                          </a>
                        ) : (
                          <a
                            href="tel:112"
                            className="btn-civic"
                            style={{
                              padding: '4px 8px',
                              fontSize: '11px',
                              textDecoration: 'none',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '4px',
                              backgroundColor: 'rgba(239, 68, 68, 0.15)',
                              color: '#fca5a5',
                              borderColor: 'rgba(239, 68, 68, 0.4)'
                            }}
                            title="No direct facility phone number on file — dials National Emergency Line 112"
                          >
                            <Phone size={11} /> Emergency Line (112)
                          </a>
                        )}

                        {onViewOnMap && haven.coordinates && (
                          <button
                            type="button"
                            onClick={() => {
                              if (!haven.coordinates) return;
                              onViewOnMap(haven.coordinates);
                              onClose();
                            }}
                            className="btn-civic"
                            style={{
                              padding: '4px 8px',
                              fontSize: '11px',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '4px'
                            }}
                            title="View location on map"
                          >
                            <MapPin size={11} /> Map
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            onLockSafeHaven(haven);
                            onClose();
                          }}
                          className="btn-civic btn-primary-amber"
                          style={{
                            padding: '4px 10px',
                            fontSize: '11px',
                            fontWeight: 800,
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px'
                          }}
                          title={`Calculate safest illuminated route to ${haven.name}`}
                        >
                          <Navigation size={11} /> Reroute Here
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* OpenStreetMap Attribution */}
          <div style={{ fontSize: '10px', color: 'var(--text-muted, #94a3b8)', borderTop: '1px solid rgba(255, 255, 255, 0.08)', paddingTop: '8px', textAlign: 'center' }}>
            Facility data ©{' '}
            <a
              href="https://www.openstreetmap.org/copyright"
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: '#93c5fd', textDecoration: 'underline' }}
            >
              OpenStreetMap contributors
            </a>{' '}
            (ODbL) &amp; local emergency directories.
          </div>
        </div>
      </div>
    </div>
  );
};

export default SafeSheltersModal;
