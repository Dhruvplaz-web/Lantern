/**
 * Lantern - Emergency SOS Cockpit Modal
 * 
 * Life-safety emergency cockpit designed for immediate high-stress activation:
 * - 1-tap call to 112 and the women helpline 1091
 * - Text all guardians by SMS from the phone's own messaging app (works with no internet)
 * - SOS on an active live share (guardian page turns red), when online
 * - Siren and screen/torch strobe
 * - Nearest police stations from map data (call 112; landline numbers are not shown unless they
 *   come from OpenStreetMap)
 * Lantern never alerts police or anyone else automatically, and says so.
 */

import React, { Suspense, useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { FEATURES } from '../../config/features';
import { ErrorBoundary } from '../Common/ErrorBoundary';

const HoldToSafeCard = React.lazy(() => import('./HoldToSafeCard'));
const EvidenceClipCard = React.lazy(() => import('./EvidenceClipCard'));
import { sirenService } from '../../services/sirenService';
import { strobeService } from '../../services/strobeService';
import { realtimeTelemetry } from '../../services/realtimeTelemetryBridge';
import { initiateDirectCall, sanitizePhoneNumber, dispatchInstantWhatsApp } from '../../services/directActionService';
import { getKnownSafeHavensSync } from '../../services/liveShelterService';
import { PUNE_CATEGORIZED_POIS, PunePoi } from '../../data/punePois';
import { locationShareService } from '../../services/locationShareService';
import { buildSmsHref, sosMessage, policeMessage } from '../../utils/sms';
import { recordSosEvent, readSosLog, SosLogEntry } from '../../services/sosLogService';
import { useOnline } from '../../services/offline';
import { useSafetyText, getSafetyLanguage } from '../../i18n/safetyText';
import {
  X,
  PhoneCall,
  Phone,
  MessageSquare,
  Volume2,
  VolumeX,
  Radio,
  Send,
  CheckCircle2,
  AlertTriangle,
  Copy,
  MapPin,
  Flashlight,
  Zap,
  Maximize2
} from 'lucide-react';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  currentPosition?: [number, number];
  activeRouteName?: string;
  crossTrackDistanceMeters?: number;
  tripId?: string;
}

export const DURESS_DISMISSAL_ENABLED = false;

export const EmergencySosModal: React.FC<Props> = ({
  isOpen,
  onClose,
  currentPosition = [18.5582, 73.7915],
  activeRouteName = 'Baner Arterial Safe Boulevard',
  crossTrackDistanceMeters = 12,
  tripId = 'tr_89f2a41d'
}) => {
  const { user } = useAuth();
  const [isSirenActive, setIsSirenActive] = useState(false);
  const [isStrobeActive, setIsStrobeActive] = useState(false);
  const [isTorchSupported, setIsTorchSupported] = useState(false);
  const [strobePulseState, setStrobePulseState] = useState(false);
  const [isFullscreenStrobe, setIsFullscreenStrobe] = useState(false);
  const [duressPin, setDuressPin] = useState('');
  const [duressState, setDuressState] = useState<'idle' | 'triggered'>('idle');
  const [freshGps, setFreshGps] = useState<{ coords: [number, number]; accuracyMeters: number; timestamp: number } | null>(null);
  const [gpsStatus, setGpsStatus] = useState<'checking' | 'ready' | 'unavailable'>('checking');
  const [battery, setBattery] = useState<number | null>(null);
  // All hooks must run before the early return below (a hook after it crashed SOS: React #310).
  const [sosCallBanner, setSosCallBanner] = useState<string | null>(null);
  const [dispatchResult, setDispatchResult] = useState<'delivered' | 'not_delivered' | null>(null);
  const [startingShareSos, setStartingShareSos] = useState(false);
  const [shareSosError, setShareSosError] = useState<string | null>(null);
  const [copiedSosText, setCopiedSosText] = useState(false);
  const [incidentNote, setIncidentNote] = useState('');
  const [postingLog, setPostingLog] = useState(false);
  const [postLogStatus, setPostLogStatus] = useState<string | null>(null);
  const [recentLogs, setRecentLogs] = useState<SosLogEntry[]>([]);
  const online = useOnline();
  const tx = useSafetyText();

  useEffect(() => {
    if (!isOpen) return;
    setDispatchResult(null);
    setShareSosError(null);
    setCopiedSosText(false);
    setPostLogStatus(null);
    setRecentLogs(readSosLog().slice(0, 5));
    (navigator as any).getBattery?.().then((b: any) => setBattery(Math.round(b.level * 100))).catch(() => setBattery(null));
  }, [isOpen]);

  // Subscribe to strobe 8Hz pulses for real-time visual feedback
  useEffect(() => {
    const unsubscribe = strobeService.subscribe((isHigh, isTorch) => {
      setStrobePulseState(isHigh);
      setIsTorchSupported(isTorch);
    });
    return () => {
      unsubscribe();
    };
  }, []);

  // Request a fresh GPS fix (maximumAge: 0) when SOS modal opens — never use localStorage or IP fallback
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setFreshGps(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsStatus('unavailable');
      return;
    }
    setGpsStatus('checking');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (!active) return;
        setFreshGps({
          coords: [pos.coords.latitude, pos.coords.longitude],
          accuracyMeters: Math.round(pos.coords.accuracy),
          timestamp: pos.timestamp || Date.now()
        });
        setGpsStatus('ready');
      },
      () => {
        if (!active) return;
        setFreshGps(null);
        setGpsStatus('unavailable');
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 8000 }
    );
    return () => {
      active = false;
    };
  }, [isOpen]);

  // Stop siren and hardware strobe when modal closes
  useEffect(() => {
    if (!isOpen) {
      if (isSirenActive) {
        sirenService.stopSiren();
        setIsSirenActive(false);
      }
      if (isStrobeActive) {
        strobeService.stopStrobe();
        setIsStrobeActive(false);
      }
      setIsFullscreenStrobe(false);
    }
  }, [isOpen]);

  // Handle ESC key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        if (isSirenActive) sirenService.stopSiren();
        if (isStrobeActive) strobeService.stopStrobe();
        setIsFullscreenStrobe(false);
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSirenActive, isStrobeActive, onClose]);

  if (!isOpen) return null;

  const toggleSiren = () => {
    if (isSirenActive) {
      sirenService.stopSiren();
      setIsSirenActive(false);
    } else {
      sirenService.startSiren();
      setIsSirenActive(true);
    }
  };

  const toggleStrobe = async () => {
    if (isStrobeActive) {
      strobeService.stopStrobe();
      setIsStrobeActive(false);
      setIsFullscreenStrobe(false);
    } else {
      setIsStrobeActive(true);
      const torchWorked = await strobeService.startStrobe();
      setIsTorchSupported(torchWorked);
    }
  };

  const toggleAllDeterrents = async () => {
    const shouldActivate = !isSirenActive || !isStrobeActive;
    if (shouldActivate) {
      if (!isSirenActive) {
        sirenService.startSiren();
        setIsSirenActive(true);
      }
      if (!isStrobeActive) {
        setIsStrobeActive(true);
        const torchWorked = await strobeService.startStrobe();
        setIsTorchSupported(torchWorked);
      }
    } else {
      sirenService.stopSiren();
      setIsSirenActive(false);
      strobeService.stopStrobe();
      setIsStrobeActive(false);
      setIsFullscreenStrobe(false);
    }
  };

  const handleDispatchSos = async (isDuress: boolean = false) => {
    const effectiveTripId = tripId || 'safe_commute_live';
    const sosCoords: [number, number] = freshGps ? freshGps.coords : [0, 0];
    const pub = await realtimeTelemetry.publishTelemetry({
      tripId: effectiveTripId,
      type: 'EMERGENCY_SOS',
      commuterName: user?.displayName || 'Citizen Commuter',
      coordinates: sosCoords,
      speedKmh: 0,
      batteryPercent: battery ?? undefined,
      crossTrackMeters: crossTrackDistanceMeters,
      isDeviated: crossTrackDistanceMeters > 50,
      isStationary: true,
      activeRouteName: activeRouteName,
      progressPercent: 0,
      isSilentDuress: isDuress,
      emergencyReason: isDuress ? 'Coercion PIN entered' : 'Emergency 112 SOS button pressed in Cockpit',
      timestamp: Date.now()
    });
    setDispatchResult(pub.delivered ? 'delivered' : 'not_delivered');
    return pub;
  };

  const handleStartLiveShareAndSos = async () => {
    setStartingShareSos(true);
    setShareSosError(null);
    try {
      if (!locationShareService.getSession().isActive) {
        await locationShareService.startSharing(
          primaryGuardian?.name || 'Guardian',
          primaryGuardian?.phone || '',
          { durationMinutes: 120, displayName: user?.displayName?.split(' ')[0] || 'Surakshit Path user' }
        );
      }
      const ok = await locationShareService.setSos(true);
      setDispatchResult(ok ? 'delivered' : 'not_delivered');
      if (!ok) {
        setShareSosError('Live share started, but flagging SOS failed. Try again or use Call 112 / SMS.');
      }
    } catch (err: any) {
      setShareSosError(err?.message || 'Could not start live share. Use Call 112 or SMS above.');
    } finally {
      setStartingShareSos(false);
    }
  };

  const handleCopySosText = () => {
    navigator.clipboard?.writeText(smsText).then(() => {
      setCopiedSosText(true);
      setTimeout(() => setCopiedSosText(false), 2500);
    }).catch(() => {
      setSosCallBanner('Could not copy automatically. Long-press your coordinates below.');
      setTimeout(() => setSosCallBanner(null), 3500);
    });
  };

  const handleDuressSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!DURESS_DISMISSAL_ENABLED) return;
    const configuredDuressPin = localStorage.getItem('surakshit_duress_pin') || '';
    if (configuredDuressPin && duressPin === configuredDuressPin) {
      const pub = await handleDispatchSos(true);
      if (!pub.delivered) {
        setDuressPin('');
        return;
      }
      setDuressState('triggered');
      // Stop local deterrents and close neutrally without revealing duress
      sirenService.stopSiren();
      strobeService.stopStrobe();
      setIsSirenActive(false);
      setIsStrobeActive(false);
      setIsFullscreenStrobe(false);
      setTimeout(() => {
        onClose();
      }, 800);
    } else {
      setDuressPin('');
    }
  };

  // Find nearest 3 police stations from live havens & regional directory
  const candidateHavens = getKnownSafeHavensSync(currentPosition);
  const livePolice = candidateHavens.filter(h => h.type === 'police');

  const isNearPune = (
    currentPosition[0] >= 18.2 && currentPosition[0] <= 18.9 &&
    currentPosition[1] >= 73.5 && currentPosition[1] <= 74.2
  );
  const punePoiPolice = isNearPune ? PUNE_CATEGORIZED_POIS.filter((poi: PunePoi) => poi.category === 'police') : [];

  const rawStations = [
    ...livePolice
      .filter((h): h is typeof h & { coordinates: [number, number] } => Boolean(h.coordinates))
      .map(h => ({
        id: h.id,
        name: h.name,
        coordinates: h.coordinates,
        openHours: h.timing || 'Hours unverified (likely open)',
        phone: h.contact || '112'
      })),
    ...punePoiPolice.map(p => ({
      id: p.id,
      name: p.name,
      coordinates: p.coordinates,
      openHours: p.openHours,
      // Bundled directory numbers are not verified: call 112 instead.
      phone: '112'
    }))
  ];

  if (rawStations.length === 0) {
    rawStations.push({
      id: 'erss_112_fallback',
      name: 'National Emergency ERSS (112)',
      coordinates: currentPosition,
      openHours: '24/7 Pan-India Rapid Response',
      phone: '112'
    });
  }

  // Deduplicate stations
  const seenIds = new Set<string>();
  const uniqueStations = rawStations.filter(s => {
    if (seenIds.has(s.id)) return false;
    seenIds.add(s.id);
    return true;
  });

  const policeStations = uniqueStations
    .map((station) => {
      const [pLat, pLng] = station.coordinates;
      const dLat = (pLat - currentPosition[0]) * 111;
      const dLng = (pLng - currentPosition[1]) * 111 * Math.cos((pLat * Math.PI) / 180);
      const distKm = Math.sqrt(dLat * dLat + dLng * dLng);
      return {
        ...station,
        distanceKm: distKm
      };
    })
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, 3);

  const guardians = user?.trustedGuardians || [];
  const primaryGuardian = (guardians && guardians.length > 0) ? guardians[0] : null;
  const cleanPrimaryPhone = primaryGuardian ? sanitizePhoneNumber(primaryGuardian.phone) : '112';
  const primaryGuardianTelUrl = `tel:${cleanPrimaryPhone}`;


  const handleDirectDial = (phone: string, label: string) => {
    const res = initiateDirectCall(phone, label);
    void recordSosEvent({
      channel: res.phone === '112' ? 'call_112' : 'call_station',
      coords: smsPosition,
      accuracyM: freshGps?.accuracyMeters ?? shareSession.accuracyMeters,
      stationName: label,
      routeName: activeRouteName,
    }).then(() => setRecentLogs(readSosLog().slice(0, 5)));
    setSosCallBanner(`Dialing ${label} (${res.phone})... Copied to clipboard!`);
    setTimeout(() => setSosCallBanner(null), 3500);
  };

  // Location for SMS, WhatsApp, Police draft, and emergency log:
  // fresh GPS, else the last position from live sharing / the map.
  const shareSession = locationShareService.getSession();
  const smsPosition: [number, number] | null = freshGps?.coords ?? shareSession.coordinates ?? (currentPosition && (currentPosition[0] !== 0 || currentPosition[1] !== 0) ? currentPosition : null);
  const smsText = sosMessage({
    name: user?.displayName?.split(' ')[0],
    position: smsPosition,
    accuracyM: freshGps?.accuracyMeters ?? shareSession.accuracyMeters,
    positionTime: freshGps?.timestamp ?? (shareSession.lastUpdatedAt || null),
    isLastKnown: !freshGps,
    battery,
    trackingUrl: shareSession.isActive ? shareSession.shareUrl : null,
    routeName: activeRouteName,
    note: incidentNote.trim() || null,
    lang: getSafetyLanguage(),
  });
  const sosDistressText = smsText;
  const guardianNumbers = guardians.map(g => sanitizePhoneNumber(g.phone)).filter(Boolean);
  const smsAllHref = buildSmsHref(guardianNumbers, smsText);

  const handleWhatsAppSos = (phone?: string) => {
    void recordSosEvent({
      channel: 'whatsapp',
      coords: smsPosition,
      accuracyM: freshGps?.accuracyMeters ?? shareSession.accuracyMeters,
      routeName: activeRouteName,
      note: incidentNote.trim() || null,
    }).then(() => setRecentLogs(readSosLog().slice(0, 5)));
    dispatchInstantWhatsApp(phone, sosDistressText);
  };

  const handlePostEmergencyLog = async () => {
    setPostingLog(true);
    setPostLogStatus(null);
    try {
      const entry = await recordSosEvent({
        channel: 'manual_post',
        coords: smsPosition,
        accuracyM: freshGps?.accuracyMeters ?? shareSession.accuracyMeters,
        stationName: policeStations[0]?.name || null,
        routeName: activeRouteName,
        note: incidentNote.trim() || 'Manual emergency log posted from SOS modal',
      });
      setRecentLogs(readSosLog().slice(0, 5));
      setIncidentNote('');
      setPostLogStatus(
        entry.synced
          ? `Saved to device & server (${entry.digipin || 'no GPS'}). Police were NOT alerted automatically — call 112.`
          : `Saved on this device offline (${entry.digipin || 'no GPS'}). Police were NOT alerted automatically — call 112.`
      );
    } finally {
      setPostingLog(false);
    }
  };

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="emergency-sos-title"
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 9999,
          backgroundColor: 'rgba(10, 5, 5, 0.88)',
          backdropFilter: 'blur(10px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '16px',
          animation: 'fadeIn 0.15s ease-out'
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            if (isSirenActive) sirenService.stopSiren();
            onClose();
          }
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: '540px',
            maxHeight: '92vh',
            backgroundColor: 'var(--surface-elevated, #16181f)',
            border: '2px solid var(--danger-crimson, #ef4444)',
            borderRadius: '16px',
            boxShadow: '0 24px 64px rgba(239, 68, 68, 0.35), 0 0 0 1px rgba(255, 255, 255, 0.08)',
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column'
          }}
        >
          {/* Urgent Pulsing Header */}
          <div
            style={{
              padding: '18px 24px',
              backgroundColor: 'rgba(239, 68, 68, 0.15)',
              borderBottom: '1px solid rgba(239, 68, 68, 0.3)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div
                style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '10px',
                  backgroundColor: 'var(--danger-crimson, #ef4444)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#fff',
                  boxShadow: '0 0 16px rgba(239, 68, 68, 0.8)'
                }}
              >
                <Radio size={20} className="animate-pulse" />
              </div>
              <div>
                <h2
                  id="emergency-sos-title"
                  style={{
                    fontSize: '18px',
                    fontWeight: 900,
                    color: '#fff',
                    margin: 0,
                    letterSpacing: '0.02em',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px'
                  }}
                >
                  <span>EMERGENCY SOS COCKPIT</span>
                  <span
                    style={{
                      fontSize: '10px',
                      fontWeight: 800,
                      backgroundColor: 'rgba(239, 68, 68, 0.3)',
                      border: '1px solid var(--danger-crimson, #ef4444)',
                      color: '#fca5a5',
                      padding: '2px 8px',
                      borderRadius: '9999px'
                    }}
                  >
                    MANUAL CALL / MSG
                  </span>
                </h2>
                <p style={{ fontSize: '11px', color: '#fca5a5', margin: '2px 0 0 0' }}>
                  Alert NOT sent automatically. Call 112 or send a message below.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                if (isSirenActive) {
                  sirenService.stopSiren();
                  setIsSirenActive(false);
                }
                if (isStrobeActive) {
                  strobeService.stopStrobe();
                  setIsStrobeActive(false);
                  setIsFullscreenStrobe(false);
                }
                onClose();
              }}
              style={{
                background: 'rgba(255, 255, 255, 0.08)',
                border: 'none',
                borderRadius: '50%',
                width: '32px',
                height: '32px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--text-muted, #94a3b8)',
                cursor: 'pointer'
              }}
              title="Close"
            >
              <X size={16} />
            </button>
          </div>

          {/* Scrollable Body */}
          <div style={{ padding: '20px 24px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {/* Works with no internet: SMS from the phone's own app, and a normal call to 112. */}
            <div data-testid="sos-quick-actions" style={{ display: 'grid', gridTemplateColumns: guardianNumbers.length ? '1fr 1fr' : '1fr', gap: '10px' }}>
              <a href="tel:112" className="btn-civic btn-danger-crimson" style={{ padding: '14px', justifyContent: 'center', fontSize: '15px', fontWeight: 800, textDecoration: 'none' }}>
                <PhoneCall size={16} /> {tx.call112}
              </a>
              {guardianNumbers.length > 0 && (
                <a href={smsAllHref} data-testid="sos-sms-all" className="btn-civic" style={{ padding: '14px', justifyContent: 'center', fontSize: '15px', fontWeight: 800, textDecoration: 'none', backgroundColor: 'rgba(59,130,246,0.2)', color: '#bfdbfe' }}>
                  <MessageSquare size={16} /> {tx.textGuardians(guardianNumbers.length)}
                </a>
              )}
            </div>
            <button
              type="button"
              onClick={handleCopySosText}
              className="btn-civic"
              style={{ width: '100%', padding: '10px 12px', justifyContent: 'center', fontSize: '12px', fontWeight: 700 }}
            >
              {copiedSosText ? <CheckCircle2 size={14} color="#6ee7b7" /> : <Copy size={14} />}
              <span>{copiedSosText ? 'SOS message & GPS copied' : 'Copy SOS message & GPS'}</span>
            </button>
            <div data-testid="sos-connection" style={{ fontSize: '11px', color: online ? 'var(--text-muted)' : '#fde68a', lineHeight: 1.45 }}>
              {online ? tx.smsOnlineHelp : guardianNumbers.length > 0 ? tx.smsOfflineHelp : tx.callOfflineHelp}
              {!smsPosition && tx.noLocationYet}
              {guardianNumbers.length === 0 && tx.addGuardians}
            </div>
            {/* Honest Manual-Action Banner */}
            <div role="alert" style={{
              backgroundColor: 'rgba(239, 68, 68, 0.16)',
              border: '1px solid rgba(239, 68, 68, 0.5)',
              color: '#fecaca',
              padding: '10px 12px',
              borderRadius: '8px',
              fontSize: '11px',
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px'
            }}>
              <span>
                Alert NOT sent automatically. This website does NOT monitor you when closed or when your screen is off, and alerts nobody automatically. You must press Send in WhatsApp or SMS yourself.
              </span>
              <a
                href="tel:112"
                style={{
                  backgroundColor: '#ef4444',
                  color: '#fff',
                  padding: '4px 10px',
                  borderRadius: '6px',
                  textDecoration: 'none',
                  fontWeight: 800,
                  fontSize: '11px',
                  flexShrink: 0
                }}
              >
                Call 112
              </a>
            </div>

            {/* Direct Dialing Toast Feedback */}
            {sosCallBanner && (
              <div style={{
                backgroundColor: 'rgba(16, 185, 129, 0.2)',
                border: '1px solid var(--safe-emerald, #10b981)',
                color: '#fff',
                padding: '8px 12px',
                borderRadius: '8px',
                fontSize: '11px',
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                gap: '6px'
              }}>
                <CheckCircle2 size={14} color="var(--safe-emerald, #10b981)" />
                <span>{sosCallBanner}</span>
              </div>
            )}

            {/* Primary Guardian Direct Call & WhatsApp Dispatch (Mobile & Laptop Ready) */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '10px' }}>
              <a
                href={primaryGuardianTelUrl}
                onClick={(e) => {
                  e.preventDefault();
                  handleDirectDial(cleanPrimaryPhone, primaryGuardian ? primaryGuardian.name : "National Police (112)");
                }}
                style={{
                  textDecoration: 'none',
                  backgroundColor: 'rgba(16, 185, 129, 0.16)',
                  border: '1.5px solid var(--safe-emerald, #10b981)',
                  color: '#fff',
                  padding: '12px 14px',
                  borderRadius: '12px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  fontWeight: 900,
                  fontSize: '12px',
                  boxShadow: '0 4px 14px rgba(16, 185, 129, 0.25)',
                  transition: 'transform 0.1s ease',
                  cursor: 'pointer'
                }}
                title={`Direct Call: ${primaryGuardian ? primaryGuardian.name : "National Police (112)"}`}
              >
                <PhoneCall size={16} color="var(--safe-emerald, #10b981)" />
                <span>{primaryGuardian ? `Call ${primaryGuardian.name.split(' ')[0]}` : 'Call Guardian'}</span>
              </a>

              <button
                type="button"
                onClick={() => handleWhatsAppSos(cleanPrimaryPhone !== '112' ? cleanPrimaryPhone : undefined)}
                style={{
                  backgroundColor: 'rgba(37, 211, 102, 0.14)',
                  border: '1.5px solid #25d366',
                  color: '#fff',
                  padding: '12px 14px',
                  borderRadius: '12px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  fontWeight: 900,
                  fontSize: '12px',
                  boxShadow: '0 4px 14px rgba(37, 211, 102, 0.25)',
                  transition: 'transform 0.1s ease',
                  cursor: 'pointer'
                }}
                title="Open WhatsApp Distress Channel Instantly (No Intermediate Web Redirect)"
              >
                <MessageSquare size={16} color="#25d366" />
                <span>WhatsApp (tap Send)</span>
              </button>
            </div>

            {/* Secondary National Women Helplines (verified 2026-12-28) */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '10px' }}>
              <a
                href="tel:181"
                onClick={(e) => {
                  e.preventDefault();
                  handleDirectDial('181', 'Women Helpline (181)');
                }}
                style={{
                  textDecoration: 'none',
                  backgroundColor: '#be185d',
                  color: '#fff',
                  padding: '14px 16px',
                  borderRadius: '12px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  fontWeight: 800,
                  fontSize: '13px',
                  boxShadow: '0 4px 14px rgba(190, 24, 93, 0.35)',
                  transition: 'transform 0.1s ease',
                  cursor: 'pointer'
                }}
                title="Direct Call 181 Women Helpline (GoI MWCD — checked 2026-12-28)"
              >
                <PhoneCall size={16} />
                <span>Women (181)</span>
              </a>

              <a
                href="tel:1091"
                onClick={(e) => {
                  e.preventDefault();
                  handleDirectDial('1091', 'Women Distress Helpline (1091)');
                }}
                style={{
                  textDecoration: 'none',
                  backgroundColor: '#7c3aed',
                  color: '#fff',
                  padding: '14px 16px',
                  borderRadius: '12px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  fontWeight: 800,
                  fontSize: '13px',
                  boxShadow: '0 4px 14px rgba(124, 58, 237, 0.35)',
                  transition: 'transform 0.1s ease',
                  cursor: 'pointer'
                }}
                title="Direct Call 1091 Women Distress Helpline (checked 2026-12-28)"
              >
                <PhoneCall size={16} />
                <span>Women (1091)</span>
              </a>
            </div>

            {/* Hardware Strobe Beacon & Acoustic Siren Deterrent Panel */}
            <div
              style={{
                backgroundColor: (isSirenActive || isStrobeActive) ? 'rgba(239, 68, 68, 0.12)' : 'rgba(255, 255, 255, 0.03)',
                border: (isSirenActive || isStrobeActive) ? '1.5px solid var(--danger-crimson)' : '1px solid rgba(255, 255, 255, 0.08)',
                borderRadius: '14px',
                padding: '12px 14px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
                transition: 'all 0.2s ease',
                boxShadow: (isSirenActive || isStrobeActive) ? '0 0 24px rgba(239, 68, 68, 0.25)' : 'none'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ fontSize: '11px', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  ACOUSTIC & OPTICAL DETERRENT
                </div>
                {(isSirenActive || isStrobeActive) && (
                  <span
                    style={{
                      fontSize: '10px',
                      fontWeight: 800,
                      color: '#ffffff',
                      backgroundColor: strobePulseState ? 'var(--danger-crimson)' : '#f59e0b',
                      padding: '2px 8px',
                      borderRadius: '9999px',
                      letterSpacing: '0.04em',
                      transition: 'background-color 0.1s ease'
                    }}
                  >
                    ACTIVE 8Hz
                  </span>
                )}
              </div>

              {/* Master Toggle: Maximum Deterrent (Both Siren & Strobe) */}
              <button
                type="button"
                onClick={toggleAllDeterrents}
                style={{
                  padding: '12px 16px',
                  backgroundColor: (isSirenActive && isStrobeActive) ? 'var(--danger-crimson)' : 'rgba(239, 68, 68, 0.18)',
                  border: (isSirenActive && isStrobeActive) ? '2px solid #ffffff' : '1.5px solid var(--danger-crimson)',
                  borderRadius: '10px',
                  color: '#ffffff',
                  fontSize: '13px',
                  fontWeight: 900,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  boxShadow: (isSirenActive && isStrobeActive) ? '0 0 20px rgba(239, 68, 68, 0.6)' : 'none',
                  transition: 'all 0.15s ease'
                }}
              >
                <Zap size={16} />
                <span>{(isSirenActive && isStrobeActive) ? 'Stop Maximum Deterrent 🛑' : '🚨 Max Deterrent (Siren + Strobe Beacon)'}</span>
              </button>

              {/* Two Granular Controls: Acoustic Siren & Strobe Beacon */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '8px' }}>
                {/* Siren Only Button */}
                <button
                  type="button"
                  onClick={toggleSiren}
                  style={{
                    padding: '9px 12px',
                    backgroundColor: isSirenActive ? 'rgba(245, 158, 11, 0.25)' : 'rgba(255, 255, 255, 0.05)',
                    border: isSirenActive ? '1.5px solid var(--accent-amber)' : '1px solid rgba(255, 255, 255, 0.12)',
                    borderRadius: '8px',
                    color: isSirenActive ? 'var(--accent-amber)' : 'var(--text-primary)',
                    fontSize: '11px',
                    fontWeight: 800,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px'
                  }}
                >
                  {isSirenActive ? <VolumeX size={14} /> : <Volume2 size={14} />}
                  <span>{isSirenActive ? 'Stop Siren' : '🔊 Acoustic Siren'}</span>
                </button>

                {/* Hardware Strobe Only Button */}
                <button
                  type="button"
                  onClick={toggleStrobe}
                  style={{
                    padding: '9px 12px',
                    backgroundColor: isStrobeActive ? 'rgba(239, 68, 68, 0.25)' : 'rgba(255, 255, 255, 0.05)',
                    border: isStrobeActive ? '1.5px solid var(--danger-crimson)' : '1px solid rgba(255, 255, 255, 0.12)',
                    borderRadius: '8px',
                    color: isStrobeActive ? 'var(--danger-crimson)' : 'var(--text-primary)',
                    fontSize: '11px',
                    fontWeight: 800,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px'
                  }}
                >
                  <Flashlight size={14} />
                  <span>{isStrobeActive ? 'Stop Strobe' : '🔦 Strobe Beacon'}</span>
                </button>
              </div>

              {/* Strobe Status & Fullscreen Trigger (when Strobe is active) */}
              {isStrobeActive && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '6px 10px',
                    backgroundColor: 'rgba(0, 0, 0, 0.3)',
                    borderRadius: '6px',
                    fontSize: '10px'
                  }}
                >
                  <span style={{ color: isTorchSupported ? 'var(--safe-emerald)' : 'var(--accent-amber)', fontWeight: 700 }}>
                    {isTorchSupported ? '🔦 Physical Camera LED Strobe Active' : '🖥️ Screen Optical Strobe Active'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsFullscreenStrobe(true)}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#ffffff',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      cursor: 'pointer',
                      fontSize: '10px',
                      fontWeight: 700,
                      textDecoration: 'underline'
                    }}
                  >
                    <Maximize2 size={11} />
                    <span>Fullscreen Beacon</span>
                  </button>
                </div>
              )}
            </div>

            {/* Live Location Telematics Card */}
            <div
              style={{
                backgroundColor: 'rgba(255, 255, 255, 0.03)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                borderRadius: '12px',
                padding: '14px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                  <MapPin size={12} color="var(--accent-amber, #f59e0b)" />
                  <span>CURRENT GPS FIX</span>
                </div>
                <span style={{ fontSize: '11px', fontWeight: 700, color: freshGps ? 'var(--safe-emerald, #10b981)' : 'var(--accent-amber, #f59e0b)' }}>
                  {freshGps
                    ? `±${freshGps.accuracyMeters}m · ${new Date(freshGps.timestamp).toLocaleTimeString()}`
                    : gpsStatus === 'checking'
                      ? 'Checking fresh GPS...'
                      : 'GPS check failed (location unavailable)'}
                </span>
              </div>

              <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
                {activeRouteName}
              </div>

              <div style={{ display: 'flex', gap: '16px', fontSize: '11px', color: 'var(--text-muted)' }}>
                <span>
                  Coordinates: <strong style={{ color: '#fff' }}>{freshGps ? `${freshGps.coords[0].toFixed(5)}, ${freshGps.coords[1].toFixed(5)}` : 'location unavailable'}</strong>
                </span>
                <span>
                  Corridor Adherence: <strong style={{ color: crossTrackDistanceMeters > 50 ? 'var(--danger-crimson)' : 'var(--safe-emerald)' }}>{crossTrackDistanceMeters}m</strong>
                </span>
              </div>
            </div>

            {/* Broadcast to Guardians Section */}
            <div
              style={{
                backgroundColor: 'rgba(16, 185, 129, 0.06)',
                border: '1px solid rgba(16, 185, 129, 0.25)',
                borderRadius: '12px',
                padding: '14px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ fontSize: '12px', fontWeight: 800, color: 'var(--safe-emerald, #10b981)' }}>
                  TRUSTED GUARDIANS ({guardians.length})
                </div>

              </div>

              {guardians.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {guardians.map((g) => {
                    const cleanName = g.name.replace(/\s*\(.*?\)\s*/g, '').trim() || g.name;
                    const cleanRelation = g.relationship.replace(/\s+Guardian/i, '').trim() || g.relationship;
                    const cleanPhone = sanitizePhoneNumber(g.phone);

                    return (
                      <div
                        key={g.id}
                        style={{
                          fontSize: '11px',
                          color: 'var(--text-secondary)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '8px 12px',
                          backgroundColor: 'rgba(255, 255, 255, 0.03)',
                          borderRadius: '8px',
                          border: '1px solid rgba(255, 255, 255, 0.06)'
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap' }}>
                            <span style={{ fontWeight: 800, color: 'var(--text-primary)' }}>{cleanName}</span>
                            <span style={{ fontSize: '9px', fontWeight: 700, color: 'var(--accent-amber, #f59e0b)', backgroundColor: 'rgba(245, 158, 11, 0.12)', padding: '1px 5px', borderRadius: '4px', textTransform: 'uppercase' }}>{cleanRelation}</span>
                          </div>
                          <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px', whiteSpace: 'nowrap' }}>{cleanPhone}</div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                          <a
                            href={`tel:${cleanPhone}`}
                            onClick={(e) => {
                              e.preventDefault();
                              handleDirectDial(cleanPhone, cleanName);
                            }}
                            style={{
                              padding: '4px 8px',
                              backgroundColor: 'rgba(16, 185, 129, 0.2)',
                              color: 'var(--safe-emerald, #10b981)',
                              border: '1px solid var(--safe-emerald, #10b981)',
                              borderRadius: '5px',
                              textDecoration: 'none',
                              fontSize: '10px',
                              fontWeight: 700,
                              display: 'flex',
                              alignItems: 'center',
                              gap: '4px',
                              cursor: 'pointer'
                            }}
                            title={`Direct Call ${cleanName}`}
                          >
                            <Phone size={11} />
                            <span>Call</span>
                          </a>

                          <button
                            type="button"
                            onClick={() => handleWhatsAppSos(cleanPhone)}
                            style={{
                              padding: '4px 8px',
                              backgroundColor: 'rgba(37, 211, 102, 0.2)',
                              color: '#25d366',
                              border: '1px solid #25d366',
                              borderRadius: '5px',
                              fontSize: '10px',
                              fontWeight: 700,
                              display: 'flex',
                              alignItems: 'center',
                              gap: '4px',
                              cursor: 'pointer'
                            }}
                            title={`Instant WhatsApp SOS to ${cleanName}`}
                          >
                            <MessageSquare size={11} />
                            <span>Chat</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  No guardians saved yet. Surakshit Path does not contact police or anyone else automatically: call 112.
                </div>
              )}

              <button
                type="button"
                onClick={() => handleDispatchSos(false)}
                disabled={dispatchResult === 'delivered'}
                style={{
                  width: '100%',
                  padding: '10px 14px',
                  backgroundColor:
                    dispatchResult === 'delivered'
                      ? 'rgba(16, 185, 129, 0.2)'
                      : dispatchResult === 'not_delivered'
                      ? 'rgba(245, 158, 11, 0.2)'
                      : 'var(--safe-emerald, #10b981)',
                  border: dispatchResult === 'not_delivered' ? '1px solid rgba(245, 158, 11, 0.45)' : 'none',
                  borderRadius: '8px',
                  color: dispatchResult === 'not_delivered' ? '#fde68a' : '#fff',
                  fontSize: '12px',
                  fontWeight: 800,
                  cursor: dispatchResult === 'delivered' ? 'default' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px'
                }}
              >
                {dispatchResult === 'delivered' ? (
                  <>
                    <CheckCircle2 size={14} />
                    <span data-testid="sos-live-delivered">SOS shown on your guardian&apos;s live tracking page</span>
                  </>
                ) : dispatchResult === 'not_delivered' ? (
                  <>
                    <AlertTriangle size={14} />
                    <span data-testid="sos-live-not-delivered">Not delivered (no live share or no internet). Tap to retry or start live share below.</span>
                  </>
                ) : (
                  <>
                    <Send size={14} />
                    <span>Flag SOS on my live share</span>
                  </>
                )}
              </button>

              {dispatchResult !== 'delivered' && !shareSession.isActive && online && (
                <button
                  type="button"
                  onClick={handleStartLiveShareAndSos}
                  disabled={startingShareSos}
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    backgroundColor: 'rgba(59, 130, 246, 0.18)',
                    border: '1px solid rgba(59, 130, 246, 0.45)',
                    borderRadius: '8px',
                    color: '#bfdbfe',
                    fontSize: '12px',
                    fontWeight: 800,
                    cursor: startingShareSos ? 'wait' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px'
                  }}
                >
                  <Radio size={14} />
                  <span>{startingShareSos ? 'Starting live share & SOS…' : 'Start Live Share & Flag SOS'}</span>
                </button>
              )}

              {shareSosError && (
                <div role="alert" style={{ fontSize: '11px', color: '#fecaca', lineHeight: 1.4 }}>
                  {shareSosError}
                </div>
              )}
            </div>

            {/* Emergency Incident Posting (offline-first localStorage + /api/sos/events) */}
            <div style={{
              backgroundColor: 'rgba(255, 255, 255, 0.03)',
              border: '1px solid rgba(255, 255, 255, 0.1)',
              borderRadius: '10px',
              padding: '10px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px'
            }}>
              <div style={{ fontSize: '11px', fontWeight: 800, color: 'var(--text-primary)', textTransform: 'uppercase' }}>
                Post Emergency Log (Saved locally & server)
              </div>
              <textarea
                aria-label="Emergency situation note"
                value={incidentNote}
                onChange={(e) => setIncidentNote(e.target.value)}
                maxLength={300}
                rows={2}
                placeholder="Optional note added to SMS/WhatsApp drafts & log (e.g. landmark, vehicle number)..."
                style={{
                  width: '100%',
                  backgroundColor: 'rgba(15, 23, 42, 0.7)',
                  border: '1px solid rgba(255, 255, 255, 0.14)',
                  borderRadius: '8px',
                  padding: '8px 10px',
                  color: '#fff',
                  fontSize: '12px',
                  resize: 'vertical'
                }}
              />
              <button
                type="button"
                onClick={handlePostEmergencyLog}
                disabled={postingLog}
                data-testid="post-emergency-log-btn"
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  backgroundColor: 'rgba(245, 158, 11, 0.18)',
                  border: '1px solid rgba(245, 158, 11, 0.45)',
                  borderRadius: '8px',
                  color: '#fde68a',
                  fontSize: '12px',
                  fontWeight: 800,
                  cursor: postingLog ? 'wait' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px'
                }}
              >
                <Send size={13} />
                <span>{postingLog ? 'Saving log…' : 'Save Emergency Post (does not notify police)'}</span>
              </button>
              {postLogStatus && (
                <div role="status" data-testid="post-emergency-log-status" style={{ fontSize: '11px', color: '#fde68a', lineHeight: 1.4 }}>
                  {postLogStatus}
                </div>
              )}
              {recentLogs.length > 0 && (
                <div style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <strong style={{ color: 'var(--text-secondary)' }}>Recent device log ({recentLogs.length}):</strong>
                  {recentLogs.slice(0, 3).map((l) => (
                    <div key={l.id} style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {l.channel.replace('_', ' ')} {l.digipin ? `· ${l.digipin}` : ''} {l.note ? `· ${l.note}` : ''}
                      </span>
                      <span style={{ flexShrink: 0, color: l.synced ? '#6ee7b7' : '#fde68a' }}>
                        {l.synced ? 'Synced' : 'Local'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Nearest Police Stations Directory */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ fontSize: '11px', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                Nearest police stations (from map data) · call 112
              </div>

              {policeStations.map((station) => {
                const stDraft = policeMessage({
                  name: user?.displayName?.split(' ')[0],
                  stationName: station.name,
                  position: smsPosition,
                  accuracyM: freshGps?.accuracyMeters ?? shareSession.accuracyMeters,
                  positionTime: freshGps?.timestamp ?? (shareSession.lastUpdatedAt || null),
                  isLastKnown: !freshGps,
                  battery,
                  trackingUrl: shareSession.isActive ? shareSession.shareUrl : null,
                  routeName: activeRouteName,
                  note: incidentNote.trim() || null,
                });
                const stSmsHref = buildSmsHref([sanitizePhoneNumber(station.phone || '112')], stDraft);
                return (
                <div
                  key={station.id}
                  style={{
                    backgroundColor: 'rgba(255, 255, 255, 0.02)',
                    border: '1px solid rgba(255, 255, 255, 0.08)',
                    borderRadius: '10px',
                    padding: '10px 12px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '10px'
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-primary)' }}>
                      {station.name}
                    </div>
                    <div style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'flex', gap: '8px', marginTop: '2px' }}>
                      <span>{station.distanceKm.toFixed(1)} km away</span>
                      <span>·</span>
                      <span style={{ color: 'var(--safe-emerald, #10b981)' }}>{station.openHours.split('·')[0]}</span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
                    {station.phone && (
                      <a
                        href={`tel:${sanitizePhoneNumber(station.phone)}`}
                        onClick={(e) => {
                          e.preventDefault();
                          handleDirectDial(station.phone || '112', station.name);
                        }}
                        style={{
                          padding: '6px 10px',
                          backgroundColor: 'rgba(99, 102, 241, 0.15)',
                          border: '1px solid rgba(99, 102, 241, 0.4)',
                          borderRadius: '6px',
                          color: '#a5b4fc',
                          textDecoration: 'none',
                          fontSize: '11px',
                          fontWeight: 700,
                          display: 'flex',
                          alignItems: 'center',
                          gap: '4px',
                          cursor: 'pointer'
                        }}
                        title={`Direct Call: ${station.name}`}
                      >
                        <PhoneCall size={11} />
                        <span>Call</span>
                      </a>
                    )}
                    <a
                      href={stSmsHref}
                      onClick={() => {
                        void recordSosEvent({ channel: 'police_draft', coords: smsPosition, stationName: station.name, routeName: activeRouteName, note: incidentNote.trim() || null });
                      }}
                      style={{
                        padding: '6px 10px',
                        backgroundColor: 'rgba(59, 130, 246, 0.15)',
                        border: '1px solid rgba(59, 130, 246, 0.4)',
                        borderRadius: '6px',
                        color: '#bfdbfe',
                        textDecoration: 'none',
                        fontSize: '11px',
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px',
                      }}
                      title={`SMS draft for ${station.name} (you must tap Send)`}
                    >
                      <MessageSquare size={11} />
                      <span>SMS</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        void recordSosEvent({ channel: 'whatsapp', coords: smsPosition, stationName: station.name, routeName: activeRouteName, note: incidentNote.trim() || null });
                        dispatchInstantWhatsApp(station.phone && station.phone !== '112' ? station.phone : undefined, stDraft);
                      }}
                      style={{
                        padding: '6px 10px',
                        backgroundColor: 'rgba(16, 185, 129, 0.15)',
                        border: '1px solid rgba(16, 185, 129, 0.4)',
                        borderRadius: '6px',
                        color: '#6ee7b7',
                        fontSize: '11px',
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px',
                        cursor: 'pointer'
                      }}
                      title={`WhatsApp draft for ${station.name} (you must tap Send)`}
                    >
                      <Send size={11} />
                      <span>WA</span>
                    </button>
                  </div>
                </div>
              );})}
            </div>

            {DURESS_DISMISSAL_ENABLED && (
              <div
                style={{
                  paddingTop: '12px',
                  borderTop: '1px solid rgba(255, 255, 255, 0.06)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                    Enter 4-digit PIN to dismiss:
                  </span>
                </div>

                {duressState === 'triggered' ? (
                  <div style={{ fontSize: '11px', color: 'var(--safe-emerald)', padding: '6px 10px', backgroundColor: 'rgba(16, 185, 129, 0.1)', borderRadius: '6px' }}>
                    Alarm stopped.
                  </div>
                ) : (
                  <form onSubmit={handleDuressSubmit} style={{ display: 'flex', gap: '8px' }}>
                    <input
                      type="password"
                      maxLength={4}
                      placeholder="Enter 4-digit PIN"
                      value={duressPin}
                      onChange={(e) => setDuressPin(e.target.value)}
                      style={{
                        flex: 1,
                        backgroundColor: 'rgba(255, 255, 255, 0.04)',
                        border: '1px solid rgba(255, 255, 255, 0.1)',
                        borderRadius: '6px',
                        padding: '6px 10px',
                        fontSize: '12px',
                        color: '#fff',
                        outline: 'none',
                        textAlign: 'center',
                        letterSpacing: '0.2em'
                      }}
                    />
                    <button
                      type="submit"
                      style={{
                        padding: '6px 12px',
                        backgroundColor: 'rgba(239, 68, 68, 0.15)',
                        border: '1px solid var(--danger-crimson, #ef4444)',
                        color: '#fca5a5',
                        borderRadius: '6px',
                        fontSize: '11px',
                        fontWeight: 700,
                        cursor: 'pointer'
                      }}
                    >
                      Dismiss
                    </button>
                  </form>
                )}
              </div>
            )}

            {/* Phase 4 pilot-flagged safety tools (default OFF until real-phone night QA passes) */}
            {FEATURES.holdToSafe && (
              <ErrorBoundary fallback={null}>
                <Suspense fallback={null}>
                  <HoldToSafeCard />
                </Suspense>
              </ErrorBoundary>
            )}
            {FEATURES.evidenceLocker && (
              <ErrorBoundary fallback={null}>
                <Suspense fallback={null}>
                  <EvidenceClipCard coordinates={freshGps ? freshGps.coords : null} />
                </Suspense>
              </ErrorBoundary>
            )}
          </div>
        </div>
      </div>

      {/* Fullscreen Optical Strobe Hazard Overlay */}
      {isFullscreenStrobe && (
        <div
          onClick={() => setIsFullscreenStrobe(false)}
          role="button"
          tabIndex={0}
          aria-label="Stop Fullscreen Strobe"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 10000,
            backgroundColor: strobePulseState ? '#ffffff' : '#ef4444',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            padding: '24px',
            textAlign: 'center',
            transition: 'background-color 0.05s ease'
          }}
        >
          <div
            style={{
              backgroundColor: 'rgba(0, 0, 0, 0.88)',
              border: '2px solid #ffffff',
              color: '#ffffff',
              padding: '18px 28px',
              borderRadius: '16px',
              maxWidth: '380px',
              boxShadow: '0 12px 40px rgba(0, 0, 0, 0.8)'
            }}
          >
            <div style={{ fontSize: '18px', fontWeight: 900, letterSpacing: '0.04em' }}>
              🚨 EMERGENCY STROBE BEACON
            </div>
            <div style={{ fontSize: '12px', color: 'var(--accent-amber)', marginTop: '8px', fontWeight: 800 }}>
              {isTorchSupported ? '🔦 Hardware Camera Torch & Screen 8Hz Pulsing' : '🖥️ High-Contrast Display 8Hz Optical Flare'}
            </div>
            <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '14px', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              Tap anywhere to return to SOS Cockpit
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default EmergencySosModal;
