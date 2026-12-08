import React, { useState, useEffect, useRef } from 'react';
import L from 'leaflet';
import { RouteOption, TelemetryState } from '../../types/routing';
import { realtimeTelemetry, LiveTelemetryPacket } from '../../services/realtimeTelemetryBridge';
import { initiateDirectCall } from '../../services/directActionService';
import { getKnownSafeHavensSync } from '../../services/liveShelterService';
import {
  ShieldCheck,
  AlertTriangle,
  Phone,
  PhoneCall,
  BatteryCharging,
  Radio,
  Gauge,
  Navigation,
  ExternalLink,
  ShieldAlert,
  ArrowLeft,
  Share2,
  MapPin,
  Car,
  Wifi,
  WifiOff
} from 'lucide-react';

interface Props {
  tripId: string;
  activeRoute: RouteOption;
  telemetry: TelemetryState;
  commuterName?: string;
  commuterPhone?: string;
  onExitTracking?: () => void;
}

export const ZeroInstallGuardianView: React.FC<Props> = ({
  tripId,
  activeRoute,
  telemetry: initialTelemetry,
  commuterName,
  commuterPhone,
  onExitTracking
}) => {
  // Live state received from real-time cloud packets
  const [currentPosition, setCurrentPosition] = useState<[number, number]>(initialTelemetry.currentPosition);
  const [speedKmh, setSpeedKmh] = useState<number>(initialTelemetry.speedKmh);
  const [batteryPercent, setBatteryPercent] = useState<number>(84);
  const [crossTrackMeters, setCrossTrackMeters] = useState<number>(initialTelemetry.crossTrackDistanceMeters);
  const [isDeviated, setIsDeviated] = useState<boolean>(initialTelemetry.isDeviated);
  const [isStationary, setIsStationary] = useState<boolean>(initialTelemetry.isStationary);
  const [progressPercent, setProgressPercent] = useState<number>(initialTelemetry.progressPercent);
  const [routeName, setRouteName] = useState<string>(activeRoute.name);
  const [isConnected, setIsConnected] = useState<boolean>(true);
  const [lastHeartbeat, setLastHeartbeat] = useState<number>(Date.now());

  const [liveStreamAlert, setLiveStreamAlert] = useState<{
    duressActive: boolean;
    reason: string;
    timestamp: number;
  } | null>(null);

  const [activeRideShield, setActiveRideShield] = useState<{
    commuterName: string;
    vehicleNumber: string;
    vehicleType: string;
    destination: string;
    timestamp: number;
  } | null>(null);

  const [callInitiated, setCallInitiated] = useState(false);
  const [policeInitiated, setPoliceInitiated] = useState(false);

  // Map DOM refs
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const commuterMarkerRef = useRef<L.Marker | null>(null);
  const routePolylineRef = useRef<L.Polyline | null>(null);

  // Initialize interactive Leaflet map for guardian
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: currentPosition,
      zoom: 15,
      zoomControl: false,
      attributionControl: false
    });

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    // Clean Google Maps Roadmap tiles (zero watermark, high resolution)
    L.tileLayer('https://mt{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', {
      subdomains: ['0', '1', '2', '3'],
      maxZoom: 20
    }).addTo(map);

    // Render Safe Corridor Polyline
    if (activeRoute.coordinates && activeRoute.coordinates.length > 1) {
      routePolylineRef.current = L.polyline(activeRoute.coordinates, {
        color: '#10b981',
        weight: 5,
        opacity: 0.85,
        dashArray: undefined
      }).addTo(map);
      map.fitBounds(routePolylineRef.current.getBounds(), { padding: [40, 40] });
    }

    // Render Police Stations / Havens nearby
    const havenIcon = L.divIcon({
      className: 'guardian-haven-icon',
      html: `
        <div style="background:#2563eb; color:#fff; width:22px; height:22px; border-radius:50%; display:flex; align-items:center; justify-content:center; border:2px solid #fff; box-shadow:0 2px 6px rgba(0,0,0,0.4); font-size:11px; font-weight:800;">
          🛡️
        </div>
      `,
      iconSize: [22, 22],
      iconAnchor: [11, 11]
    });

    const candidateHavens = getKnownSafeHavensSync(currentPosition).filter(h => Boolean(h.coordinates));
    candidateHavens.slice(0, 8).forEach(haven => {
      if (!haven.coordinates) return;
      L.marker(haven.coordinates, { icon: havenIcon })
        .bindPopup(`<strong>${haven.name}</strong><br/>${haven.address}<br/>Tel: ${haven.contact || '112'}`)
        .addTo(map);
    });

    // Commuter pulsing marker
    const commuterIcon = L.divIcon({
      className: 'commuter-guardian-marker',
      html: `
        <div style="position:relative; width:32px; height:32px; display:flex; align-items:center; justify-content:center;">
          <div style="position:absolute; width:32px; height:32px; border-radius:50%; background:rgba(59,130,246,0.35); animation:pulse-ring 1.6s infinite;"></div>
          <div style="width:18px; height:18px; border-radius:50%; background:#2563eb; border:3px solid #ffffff; box-shadow:0 2px 10px rgba(0,0,0,0.5);"></div>
        </div>
      `,
      iconSize: [32, 32],
      iconAnchor: [16, 16]
    });

    commuterMarkerRef.current = L.marker(currentPosition, { icon: commuterIcon }).addTo(map);
    mapInstanceRef.current = map;

    return () => {
      map.remove();
      mapInstanceRef.current = null;
    };
  }, []);

  // Update map marker and camera when live coordinates glide in
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (commuterMarkerRef.current) {
      commuterMarkerRef.current.setLatLng(currentPosition);
    }
    map.panTo(currentPosition, { animate: true, duration: 0.8 });
  }, [currentPosition]);

  // Subscribe to Universal Cloud Real-Time Telemetry Stream
  useEffect(() => {
    const effectiveTripId = tripId || 'tr_89f2a41d';

    const unsubscribe = realtimeTelemetry.subscribeToTrip(effectiveTripId, (packet: LiveTelemetryPacket) => {
      setLastHeartbeat(packet.timestamp || Date.now());
      setIsConnected(true);

      if (packet.coordinates && Array.isArray(packet.coordinates)) {
        setCurrentPosition(packet.coordinates);
      }
      if (typeof packet.speedKmh === 'number') setSpeedKmh(packet.speedKmh);
      if (typeof packet.batteryPercent === 'number') setBatteryPercent(packet.batteryPercent);
      if (typeof packet.crossTrackMeters === 'number') setCrossTrackMeters(packet.crossTrackMeters);
      if (typeof packet.isDeviated === 'boolean') setIsDeviated(packet.isDeviated);
      if (typeof packet.isStationary === 'boolean') setIsStationary(packet.isStationary);
      if (typeof packet.progressPercent === 'number') setProgressPercent(packet.progressPercent);
      if (packet.activeRouteName) setRouteName(packet.activeRouteName);

      if (packet.type === 'EMERGENCY_SOS') {
        setLiveStreamAlert({
          duressActive: !!packet.isSilentDuress,
          reason: packet.emergencyReason || 'Critical Safety Anomaly Triggered',
          timestamp: packet.timestamp || Date.now()
        });
        playEmergencyAudioAlert();
      } else if (packet.type === 'RIDE_SHIELD' && packet.rideShieldData) {
        setActiveRideShield(packet.rideShieldData);
      }
    });

    // Watchdog check for connection liveness
    const livenessTimer = setInterval(() => {
      if (Date.now() - lastHeartbeat > 25000) {
        setIsConnected(false);
      }
    }, 5000);

    return () => {
      unsubscribe();
      clearInterval(livenessTimer);
    };
  }, [tripId, lastHeartbeat]);

  const playEmergencyAudioAlert = () => {
    try {
      const audioCtx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(880, audioCtx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(440, audioCtx.currentTime + 0.6);
      gain.gain.setValueAtTime(0.3, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.6);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.6);
    } catch {}
  };

  const isCorridorSafe = !isDeviated && !isStationary && !liveStreamAlert;
  const speedDisplay = speedKmh > 0 ? `${speedKmh.toFixed(1)} km/h` : 'Stationary (0 km/h)';

  const handleCallCommuter = () => {
    setCallInitiated(true);
    const target = commuterPhone || '+91 98000 00000';
    initiateDirectCall(target, `${commuterName || 'Commuter'} Mobile`);
    setTimeout(() => setCallInitiated(false), 3000);
  };

  const handleTriggerPolice112 = () => {
    setPoliceInitiated(true);
    initiateDirectCall('112', 'National Emergency Police (112)');
    setTimeout(() => setPoliceInitiated(false), 3000);
  };

  const handleShareLink = () => {
    if (navigator.share) {
      navigator.share({
        title: 'SurakshitPath Zero-Install Live Guardian Tracking',
        text: `Live Commute Trail: ${routeName}. Real-time tracking link:`,
        url: window.location.href
      }).catch(() => {});
    } else {
      navigator.clipboard.writeText(window.location.href);
      alert('Tracking URL copied to clipboard!');
    }
  };

  return (
    <div style={{
      position: 'fixed',
      inset: 0,
      zIndex: 9999,
      backgroundColor: 'rgba(9, 13, 20, 0.96)',
      backdropFilter: 'blur(12px)',
      display: 'flex',
      flexDirection: 'column',
      overflowY: 'auto',
      padding: '16px',
      color: 'var(--text-primary)',
      fontFamily: 'inherit'
    }}>
      {/* Top Banner Navigation */}
      <div style={{
        maxWidth: '850px',
        width: '100%',
        margin: '0 auto',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingBottom: '14px',
        borderBottom: '1px solid var(--border-subtle)'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          {onExitTracking && (
            <button
              onClick={onExitTracking}
              className="btn-civic"
              style={{ padding: '6px 10px', display: 'flex', alignItems: 'center', gap: '6px' }}
              title="Return to standard route planner"
            >
              <ArrowLeft size={14} />
              <span>Back</span>
            </button>
          )}
          <div>
            <div style={{ fontSize: '15px', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span>SurakshitPath Guardian Portal</span>
              <span style={{
                fontSize: '10px',
                padding: '2px 6px',
                borderRadius: '4px',
                backgroundColor: 'rgba(59, 130, 246, 0.2)',
                color: 'var(--haven-blue)',
                border: '1px solid var(--haven-blue)',
                fontWeight: 700
              }}>
                ZERO-INSTALL CLOUD PWA
              </span>
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span>Session: <strong className="mono-num">{tripId || 'tr_89f2a41d'}</strong></span>
              <span>•</span>
              <span style={{ display: 'flex', alignItems: 'center', gap: '4px', color: isConnected ? 'var(--safe-emerald)' : 'var(--accent-amber)' }}>
                {isConnected ? <Wifi size={11} /> : <WifiOff size={11} />}
                <strong>{isConnected ? 'Live Cloud Connected' : 'Reconnecting...'}</strong>
              </span>
            </div>
          </div>
        </div>

        <button
          onClick={handleShareLink}
          className="btn-civic"
          style={{ padding: '6px 12px', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '6px' }}
        >
          <Share2 size={13} />
          <span>Share</span>
        </button>
      </div>

      {/* Main Container */}
      <div style={{
        maxWidth: '850px',
        width: '100%',
        margin: '16px auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '16px'
      }}>
        {/* Silent Duress Emergency Banner (if triggered) */}
        {liveStreamAlert && (
          <div style={{
            backgroundColor: 'rgba(239, 68, 68, 0.22)',
            border: '2px solid var(--danger-crimson)',
            borderRadius: 'var(--radius-lg)',
            padding: '14px 18px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            boxShadow: '0 0 25px rgba(239, 68, 68, 0.45)',
            animation: 'pulse 1.8s infinite'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <ShieldAlert size={28} color="var(--danger-crimson)" />
              <div>
                <div style={{ fontSize: '14px', fontWeight: 900, color: 'var(--danger-crimson)' }}>
                  🚨 EMERGENCY SOS BROADCAST ACTIVE
                </div>
                <div style={{ fontSize: '12px', color: 'var(--text-primary)', marginTop: '2px' }}>
                  {liveStreamAlert.duressActive ? 'Silent Duress Security PIN triggered.' : 'Corridor Anomaly Escalation.'}
                  Reason: <strong>{liveStreamAlert.reason}</strong>
                </div>
              </div>
            </div>
            <button
              onClick={handleTriggerPolice112}
              className="btn-civic btn-danger-crimson"
              style={{ padding: '10px 16px', fontSize: '13px', fontWeight: 800 }}
            >
              Dispatch Police 112
            </button>
          </div>
        )}

        {/* Active Cab Ride Shield Banner */}
        {activeRideShield && (
          <div style={{
            backgroundColor: 'rgba(245, 158, 11, 0.14)',
            border: '2px solid var(--accent-amber)',
            borderRadius: 'var(--radius-lg)',
            padding: '14px 18px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            boxShadow: '0 4px 20px rgba(245, 158, 11, 0.25)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div style={{
                width: '42px',
                height: '42px',
                borderRadius: '8px',
                backgroundColor: 'rgba(245, 158, 11, 0.25)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--accent-amber)'
              }}>
                <Car size={24} />
              </div>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontSize: '13px', fontWeight: 800, color: 'var(--text-primary)' }}>
                    {activeRideShield.commuterName} is inside Monitored Cab
                  </span>
                  <span style={{
                    fontSize: '10px',
                    fontWeight: 800,
                    backgroundColor: 'var(--accent-amber)',
                    color: '#000',
                    padding: '2px 6px',
                    borderRadius: '4px',
                    textTransform: 'uppercase'
                  }}>
                    {activeRideShield.vehicleType}
                  </span>
                </div>
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                  Destination: <strong>{activeRideShield.destination}</strong>
                </div>
              </div>
            </div>

            <div style={{
              backgroundColor: '#fcd34d',
              color: '#000',
              border: '2px solid #000',
              borderRadius: '6px',
              padding: '6px 12px',
              fontWeight: 900,
              fontSize: '15px',
              letterSpacing: '0.12em'
            }}>
              {activeRideShield.vehicleNumber}
            </div>
          </div>
        )}

        {/* Interactive Live Leaflet Map Container */}
        <div style={{
          position: 'relative',
          width: '100%',
          height: '340px',
          borderRadius: 'var(--radius-lg)',
          overflow: 'hidden',
          border: '1px solid var(--border-subtle)',
          boxShadow: '0 12px 32px rgba(0, 0, 0, 0.5)'
        }}>
          <div ref={mapContainerRef} style={{ width: '100%', height: '100%' }} />

          {/* Floating Map Status Overlay */}
          <div style={{
            position: 'absolute',
            top: '12px',
            left: '12px',
            zIndex: 1000,
            backgroundColor: 'rgba(15, 23, 42, 0.85)',
            backdropFilter: 'blur(8px)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-md)',
            padding: '8px 12px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            fontSize: '11px',
            color: 'var(--text-primary)'
          }}>
            <div style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#2563eb', animation: 'pulse-ring 1.5s infinite' }} />
            <span>Live Commuter Position</span>
          </div>

          <div style={{
            position: 'absolute',
            bottom: '12px',
            left: '12px',
            zIndex: 1000,
            backgroundColor: 'rgba(15, 23, 42, 0.85)',
            backdropFilter: 'blur(8px)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-md)',
            padding: '6px 10px',
            fontSize: '11px',
            color: 'var(--text-muted)'
          }}>
            🟢 Safe Corridor Polyline • 🛡️ Nearest Police Outpost
          </div>
        </div>

        {/* Live Status HUD */}
        <div style={{
          backgroundColor: isCorridorSafe ? 'var(--safe-emerald-subtle)' : 'var(--danger-crimson-subtle)',
          border: `1px solid ${isCorridorSafe ? 'var(--safe-emerald)' : 'var(--danger-crimson)'}`,
          borderRadius: 'var(--radius-lg)',
          padding: '16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          boxShadow: isCorridorSafe ? 'var(--shadow-glow-emerald)' : 'var(--shadow-glow-crimson)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{
              width: '44px',
              height: '44px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: isCorridorSafe ? 'rgba(16, 185, 129, 0.25)' : 'rgba(239, 68, 68, 0.25)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}>
              {isCorridorSafe ? (
                <ShieldCheck size={26} color="var(--safe-emerald)" />
              ) : (
                <AlertTriangle size={26} color="var(--danger-crimson)" />
              )}
            </div>
            <div>
              <div style={{ fontSize: '14px', fontWeight: 800, color: 'var(--text-primary)' }}>
                Commuter Status: {isCorridorSafe ? 'In Transit — Safe Corridor Verified' : isDeviated ? 'Corridor Deviation Detected' : 'Stationary Stalling Alert'}
              </div>
              <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                Active Route: <strong>{routeName}</strong>
              </div>
            </div>
          </div>

          <span style={{
            fontSize: '11px',
            fontWeight: 800,
            backgroundColor: isCorridorSafe ? 'rgba(16, 185, 129, 0.25)' : 'rgba(239, 68, 68, 0.25)',
            color: isCorridorSafe ? 'var(--safe-emerald)' : 'var(--danger-crimson)',
            padding: '6px 12px',
            borderRadius: 'var(--radius-full)',
            border: `1px solid ${isCorridorSafe ? 'var(--safe-emerald)' : 'var(--danger-crimson)'}`,
            display: 'flex',
            alignItems: 'center',
            gap: '6px'
          }}>
            <Radio size={12} className="animate-pulse" />
            {isCorridorSafe ? 'ENVELOPE SECURE' : 'ANOMALY DETECTED'}
          </span>
        </div>

        {/* Corridor Safety Envelope & Metrics HUD */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: '12px'
        }}>
          {/* Commuter Speed */}
          <div style={{
            backgroundColor: 'var(--surface-card)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-md)',
            padding: '12px 14px'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: 'var(--text-muted)', fontWeight: 700 }}>
              <Gauge size={14} color="var(--haven-blue)" />
              <span>LIVE SPEED</span>
            </div>
            <div className="mono-num" style={{ fontSize: '20px', fontWeight: 800, color: 'var(--text-primary)', marginTop: '4px' }}>
              {speedDisplay}
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
              GPS Extended Kalman Smoothed
            </div>
          </div>

          {/* Phone Battery */}
          <div style={{
            backgroundColor: 'var(--surface-card)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-md)',
            padding: '12px 14px'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: 'var(--text-muted)', fontWeight: 700 }}>
              <BatteryCharging size={14} color="var(--safe-emerald)" />
              <span>PHONE BATTERY</span>
            </div>
            <div className="mono-num" style={{ fontSize: '20px', fontWeight: 800, color: 'var(--text-primary)', marginTop: '4px' }}>
              {batteryPercent}% Healthy
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
              Est. ~{(batteryPercent * 0.05).toFixed(1)}h remaining
            </div>
          </div>

          {/* Corridor Envelope & Cross-Track */}
          <div style={{
            backgroundColor: 'var(--surface-card)',
            border: `1px solid ${isDeviated ? 'var(--danger-crimson)' : 'var(--border-subtle)'}`,
            borderRadius: 'var(--radius-md)',
            padding: '12px 14px'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: 'var(--text-muted)', fontWeight: 700 }}>
              <Navigation size={14} color={isDeviated ? 'var(--danger-crimson)' : 'var(--safe-emerald)'} />
              <span>CORRIDOR BUFFER (&plusmn;50m)</span>
            </div>
            <div className="mono-num" style={{
              fontSize: '20px',
              fontWeight: 800,
              color: isDeviated ? 'var(--danger-crimson)' : 'var(--safe-emerald)',
              marginTop: '4px'
            }}>
              {crossTrackMeters}m {isDeviated ? '⚠️ OUT OF BUFFER' : '✅ IN BUFFER'}
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
              Green buffer: &plusmn;50m safe arterial
            </div>
          </div>
        </div>

        {/* Current Location & Safe Route Context */}
        <div style={{
          backgroundColor: 'var(--surface-card)',
          border: '1px solid var(--border-subtle)',
          borderRadius: 'var(--radius-lg)',
          padding: '16px'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '10px' }}>
            <div>
              <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                Active Route Corridor
              </div>
              <div style={{ fontSize: '15px', fontWeight: 800, color: 'var(--text-primary)' }}>
                {routeName}
              </div>
            </div>
            <a
              href={`https://www.google.com/maps?q=${currentPosition[0]},${currentPosition[1]}`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-civic"
              style={{ fontSize: '11px', padding: '6px 10px', display: 'flex', alignItems: 'center', gap: '5px' }}
            >
              <span>External Satellite</span>
              <ExternalLink size={12} />
            </a>
          </div>

          <div style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '14px',
            fontSize: '11px',
            color: 'var(--text-muted)',
            borderTop: '1px solid var(--border-subtle)',
            paddingTop: '10px'
          }}>
            <div>
              <MapPin size={12} style={{ display: 'inline', marginRight: '4px' }} />
              <strong>Live GPS:</strong> <span className="mono-num">{currentPosition[0].toFixed(5)}, {currentPosition[1].toFixed(5)}</span>
            </div>
            <div>
              <strong>Trip Progress:</strong> <span className="mono-num">{progressPercent}%</span>
            </div>
            <div>
              <strong>Last Cloud Ping:</strong> {new Date(lastHeartbeat).toLocaleTimeString()}
            </div>
          </div>
        </div>

        {/* One-Tap Emergency Actions */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: '12px',
          marginTop: '8px'
        }}>
          <button
            onClick={handleCallCommuter}
            className="btn-civic btn-primary-amber"
            style={{
              padding: '14px 18px',
              fontSize: '13px',
              fontWeight: 800,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px'
            }}
          >
            <Phone size={16} />
            <span>{callInitiated ? 'Calling Commuter...' : '1-Tap Call Commuter'}</span>
          </button>

          <button
            onClick={handleTriggerPolice112}
            className="btn-civic btn-danger-crimson"
            style={{
              padding: '14px 18px',
              fontSize: '13px',
              fontWeight: 800,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px'
            }}
          >
            <PhoneCall size={16} />
            <span>{policeInitiated ? 'Triggering Police 112...' : 'Trigger Local Police 112'}</span>
          </button>
        </div>

        <div style={{ textAlign: 'center', fontSize: '11px', color: 'var(--text-muted)' }}>
          SurakshitPath Zero-Install Guardian Oversight · Encrypted Cloud Pub/Sub & WebSockets · UN SDG 5 & 11
        </div>
      </div>
    </div>
  );
};

export default ZeroInstallGuardianView;
