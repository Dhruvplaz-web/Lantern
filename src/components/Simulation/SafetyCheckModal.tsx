import React, { useEffect, useState } from 'react';
import { AnomalyCheckState, TelemetryState, RouteOption } from '../../types/routing';
import { dispatchEmergencyAlert } from '../../engine/telemetryWatchdog';
import { realtimeTelemetry } from '../../services/realtimeTelemetryBridge';
import { initiateDirectCall, dispatchInstantWhatsApp } from '../../services/directActionService';
import { useAuth } from '../../context/AuthContext';
import { AlertTriangle, ShieldCheck, PhoneCall, KeyRound } from 'lucide-react';

export const DURESS_DISMISSAL_ENABLED = false;

interface Props {
  anomalyState: AnomalyCheckState;
  telemetry: TelemetryState;
  activeRoute: RouteOption;
  tripId?: string;
  onDismiss: () => void;
  onSosDispatched: () => void;
}

export const SafetyCheckModal: React.FC<Props> = ({
  anomalyState,
  telemetry,
  activeRoute,
  tripId,
  onDismiss,
  onSosDispatched
}) => {
  const { user } = useAuth();
  const guardians = user?.trustedGuardians || [];
  const [countdown, setCountdown] = useState(anomalyState.countdownSeconds || 45);
  const [isDispatched, setIsDispatched] = useState(anomalyState.sosDispatched);
  const [dispatchDetails, setDispatchDetails] = useState<string | null>(null);
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState(false);
  const [isDuressAcknowledged, setIsDuressAcknowledged] = useState(false);
  const [isStoppedNotice, setIsStoppedNotice] = useState(false);
  const [freshGps, setFreshGps] = useState<{ coords: [number, number]; accuracyMeters: number; timestamp: number } | null>(null);
  const [gpsStatus, setGpsStatus] = useState<'checking' | 'ready' | 'unavailable'>('checking');

  // Request a fresh GPS fix (maximumAge: 0) when check-in opens; never use localStorage or IP fallback
  useEffect(() => {
    if (!anomalyState.isOpen) return;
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
  }, [anomalyState.isOpen]);

  // Play gentle web audio beep alert on modal open
  useEffect(() => {
    try {
      const audioCtx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(580, audioCtx.currentTime);
      gain.gain.setValueAtTime(0.15, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.8);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.8);
    } catch {
      // AudioContext unavailable or blocked by autoplay policy
    }
  }, []);

  // Countdown timer with haptic vibration warning when < 10 seconds
  useEffect(() => {
    if (isDispatched || !anomalyState.isOpen || isDuressAcknowledged) return;

    if (countdown <= 0) {
      handleTriggerSos();
      return;
    }

    if (countdown <= 10 && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate([200, 100, 200]);
      } catch {
        // ignore
      }
    }

    const timer = setInterval(() => {
      setCountdown(prev => prev - 1);
    }, 1000);

    return () => clearInterval(timer);
  }, [countdown, isDispatched, anomalyState.isOpen, isDuressAcknowledged]);

  // Anti-Coercion Security: Escape key is strictly disabled so predators cannot silence alarms without PIN

  const handleVerifyPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!DURESS_DISMISSAL_ENABLED) {
      setIsStoppedNotice(true);
      setTimeout(() => {
        onDismiss();
      }, 900);
      return;
    }

    const userSafePin = localStorage.getItem('surakshit_security_pin') || '1234';
    const userDuressPin = localStorage.getItem('surakshit_duress_pin') || '';

    if (pin === userSafePin) {
      onDismiss();
    } else if (userDuressPin && pin === userDuressPin) {
      const pub = await realtimeTelemetry.publishTelemetry({
        tripId: tripId || 'safe_commute_live',
        type: 'EMERGENCY_SOS',
        commuterName: user?.displayName || 'Citizen Commuter',
        coordinates: freshGps ? freshGps.coords : [0, 0],
        speedKmh: telemetry.speedKmh,
        batteryPercent: 88,
        crossTrackMeters: telemetry.crossTrackDistanceMeters,
        isDeviated: true,
        isStationary: true,
        activeRouteName: activeRoute.name,
        progressPercent: telemetry.progressPercent,
        isSilentDuress: true,
        emergencyReason: 'Coercion PIN entered during corridor anomaly check-in',
        timestamp: Date.now()
      });
      if (!pub.delivered) {
        setIsDispatched(true);
        setDispatchDetails('Alert NOT sent automatically. Call 112 or message your guardian directly.');
        onSosDispatched();
        return;
      }
      setIsDuressAcknowledged(true);
      setTimeout(() => {
        onDismiss();
      }, 1500);
    } else {
      setPinError(true);
      setPin('');
      setTimeout(() => setPinError(false), 2000);
    }
  };

  const handleStopCheckIn = () => {
    setIsStoppedNotice(true);
    setTimeout(() => {
      onDismiss();
    }, 900);
  };

  const handleTriggerSos = async () => {
    setIsDispatched(true);
    const result = await dispatchEmergencyAlert(anomalyState, telemetry, activeRoute, user?.displayName || 'Citizen Commuter');

    // No back-to-back window.location navigations; user chooses Call 112 or Message Guardian separately
    const pub = await realtimeTelemetry.publishTelemetry({
      tripId: tripId || 'safe_commute_live',
      type: 'EMERGENCY_SOS',
      commuterName: user?.displayName || 'Citizen Commuter',
      coordinates: freshGps ? freshGps.coords : [0, 0],
      speedKmh: telemetry.speedKmh,
      batteryPercent: 88,
      crossTrackMeters: telemetry.crossTrackDistanceMeters,
      isDeviated: anomalyState.reason === 'deviation',
      isStationary: anomalyState.reason === 'stationary',
      activeRouteName: activeRoute.name,
      progressPercent: telemetry.progressPercent,
      isSilentDuress: false,
      emergencyReason: anomalyState.reason === 'deviation' ? 'Unacknowledged off-route corridor deviation' : 'Unacknowledged prolonged stationary dwell',
      timestamp: Date.now()
    });

    if (!result.success || !pub.delivered) {
      setDispatchDetails(result.message || 'Alert NOT sent automatically. Call 112 or message your guardian directly.');
    } else {
      setDispatchDetails(result.message);
    }

    onSosDispatched();
  };

  const handleMessagePrimaryGuardian = () => {
    const locationPart = freshGps
      ? `https://maps.google.com/?q=${freshGps.coords[0].toFixed(5)},${freshGps.coords[1].toFixed(5)} (±${freshGps.accuracyMeters}m at ${new Date(freshGps.timestamp).toLocaleTimeString()})`
      : 'location unavailable';
    const reasonText = anomalyState.reason === 'deviation' ? 'Corridor Deviation Anomaly (>85m)' : 'Prolonged Stationary Dwell Anomaly';
    const whatsappMsg = `🚨 *EMERGENCY SOS: SurakshitPath*\nUser: ${user?.displayName || 'Commuter'}\nStatus: ${reasonText}\nLive GPS: ${locationPart}\nImmediate response requested.`;
    dispatchInstantWhatsApp(guardians[0]?.phone, whatsappMsg);
  };

  if (!anomalyState.isOpen) return null;

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="safety-check-title">
      <div className="modal-dialog">
        {!isDispatched && !isDuressAcknowledged && !isStoppedNotice ? (
          <>
            <div className="modal-pulsing-icon">
              <AlertTriangle size={32} />
            </div>

            <h2 id="safety-check-title" style={{ fontSize: '20px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '8px' }}>
              Are You Safe?
            </h2>

            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.5, marginBottom: '16px' }}>
              {anomalyState.reason === 'deviation'
                ? `Telemetry Watchdog detected that you strayed ${telemetry.crossTrackDistanceMeters}m off your planned safe corridor into an unmonitored lane.`
                : 'Telemetry Watchdog detected an unexpected prolonged stop along an isolated road stretch.'}
            </p>

            <div style={{
              backgroundColor: 'var(--surface-elevated)',
              padding: '12px',
              borderRadius: '8px',
              border: '1px solid var(--border-subtle)',
              marginBottom: '16px'
            }}>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Automated SOS Dispatch in
              </div>
              <div className="countdown-timer-circle">
                {countdown}s
              </div>
              <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                Automatic alerts are not available. If not dismissed, you will be prompted to call 112 or message a guardian.
              </div>
            </div>

            {DURESS_DISMISSAL_ENABLED ? (
              <form onSubmit={handleVerifyPin} style={{ marginBottom: '14px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                  <KeyRound size={16} color="var(--safe-emerald)" />
                  <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-primary)' }}>
                    Enter 4-Digit Security PIN to Dismiss
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input
                    type="password"
                    maxLength={4}
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                    placeholder="••••"
                    aria-label="Security PIN"
                    style={{
                      flex: 1,
                      padding: '10px 14px',
                      borderRadius: '8px',
                      border: pinError ? '1.5px solid var(--danger-crimson, #ef4444)' : '1px solid var(--border-subtle)',
                      backgroundColor: 'var(--surface-elevated)',
                      color: 'var(--text-primary)',
                      fontSize: '18px',
                      letterSpacing: '0.3em',
                      textAlign: 'center'
                    }}
                    autoFocus
                  />
                  <button
                    type="submit"
                    className="btn-civic"
                    style={{ padding: '10px 16px', backgroundColor: 'var(--safe-emerald)', color: '#ffffff', fontWeight: 700 }}
                  >
                    Confirm
                  </button>
                </div>
                {pinError && (
                  <div style={{ color: 'var(--danger-crimson, #ef4444)', fontSize: '11px', marginTop: '6px', textAlign: 'center' }}>
                    Incorrect security PIN. Please try again.
                  </div>
                )}
              </form>
            ) : (
              <button
                type="button"
                onClick={handleStopCheckIn}
                className="btn-civic"
                style={{ width: '100%', padding: '10px 16px', fontSize: '13px', marginBottom: '10px', backgroundColor: 'var(--safe-emerald)', color: '#ffffff', fontWeight: 700 }}
              >
                <ShieldCheck size={16} /> I Am Safe — Stop Alarm (No Alert Sent)
              </button>
            )}

            <button
              onClick={handleTriggerSos}
              className="btn-civic btn-danger-crimson"
              style={{ width: '100%', padding: '10px 16px', fontSize: '13px' }}
            >
              <PhoneCall size={16} /> Trigger Immediate 112 SOS
            </button>
          </>
        ) : isStoppedNotice ? (
          <div style={{ textAlign: 'center', padding: '16px 0' }}>
            <div style={{ width: '56px', height: '56px', borderRadius: '50%', backgroundColor: 'rgba(16, 185, 129, 0.2)', color: 'var(--safe-emerald)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 12px' }}>
              <ShieldCheck size={32} />
            </div>
            <h3 style={{ fontSize: '18px', fontWeight: 700, color: 'var(--text-primary)' }}>Alarm stopped</h3>
            <p style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '4px' }}>
              Alarm stopped. No alert was sent.
            </p>
          </div>
        ) : DURESS_DISMISSAL_ENABLED && isDuressAcknowledged ? (
          <div style={{ textAlign: 'center', padding: '16px 0' }}>
            <div style={{ width: '56px', height: '56px', borderRadius: '50%', backgroundColor: 'rgba(16, 185, 129, 0.2)', color: 'var(--safe-emerald)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 12px' }}>
              <ShieldCheck size={32} />
            </div>
            <h3 style={{ fontSize: '18px', fontWeight: 700, color: 'var(--text-primary)' }}>Check-in closed</h3>
            <p style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '4px' }}>
              Commute corridor active.
            </p>
          </div>
        ) : (
          <>
            <div style={{
              width: '64px',
              height: '64px',
              margin: '0 auto 16px',
              borderRadius: '50%',
              backgroundColor: 'rgba(16, 185, 129, 0.15)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--safe-emerald)'
            }}>
              <ShieldCheck size={36} />
            </div>

            <h2 style={{ fontSize: '18px', fontWeight: 700, color: 'var(--danger-crimson, #ef4444)', marginBottom: '8px' }}>
              Alert NOT sent automatically. Call 112
            </h2>

            <p style={{ fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.5, marginBottom: '16px' }}>
              {dispatchDetails || 'Automatic alerts are not available. Please call 112 or message your guardian directly.'}
            </p>

            <div style={{
              textAlign: 'left',
              fontSize: '11px',
              backgroundColor: 'var(--surface-elevated)',
              padding: '12px',
              borderRadius: '8px',
              border: '1px solid var(--border-subtle)',
              marginBottom: '16px',
              color: 'var(--text-secondary)',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div><strong>Police Emergency:</strong> Dial 112 directly</div>
                <a
                  href="tel:112"
                  onClick={(e) => {
                    e.preventDefault();
                    initiateDirectCall('112', 'National Emergency 112');
                  }}
                  style={{
                    backgroundColor: '#ef4444',
                    color: '#ffffff',
                    borderRadius: '4px',
                    padding: '4px 10px',
                    fontSize: '11px',
                    fontWeight: 700,
                    textDecoration: 'none'
                  }}
                >
                  Call 112
                </a>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <strong>Guardian:</strong> {guardians.length > 0 ? `${guardians[0].name} (${guardians[0].phone})` : 'Manual WhatsApp'}
                </div>
                <button
                  type="button"
                  onClick={handleMessagePrimaryGuardian}
                  style={{
                    backgroundColor: 'rgba(37, 211, 102, 0.2)',
                    color: '#25d366',
                    border: '1px solid #25d366',
                    borderRadius: '4px',
                    padding: '4px 10px',
                    fontSize: '11px',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  Message Guardian (tap Send)
                </button>
              </div>
              <div style={{ marginTop: '4px', color: 'var(--haven-blue)', fontFamily: 'monospace' }}>
                GPS: {freshGps ? `${freshGps.coords[0].toFixed(5)}, ${freshGps.coords[1].toFixed(5)} (±${freshGps.accuracyMeters}m · ${new Date(freshGps.timestamp).toLocaleTimeString()})` : gpsStatus === 'checking' ? 'Checking fresh GPS...' : 'location unavailable'}
              </div>
            </div>

            <button
              onClick={onDismiss}
              className="btn-civic btn-primary-amber"
              style={{ width: '100%', padding: '10px' }}
            >
              Close & Continue Trip
            </button>
          </>
        )}
      </div>
    </div>
  );
};
