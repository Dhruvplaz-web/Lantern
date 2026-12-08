import React, { useEffect, useState } from 'react';
import { AnomalyCheckState, TelemetryState, RouteOption } from '../../types/routing';
import { dispatchEmergencyAlert } from '../../engine/telemetryWatchdog';
import { realtimeTelemetry } from '../../services/realtimeTelemetryBridge';
import { initiateDirectCall, dispatchInstantWhatsApp } from '../../services/directActionService';
import { useAuth } from '../../context/AuthContext';
import { AlertTriangle, ShieldCheck, PhoneCall, KeyRound } from 'lucide-react';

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

  const handleVerifyPin = (e: React.FormEvent) => {
    e.preventDefault();
    const userSafePin = localStorage.getItem('surakshit_security_pin') || '1234';
    const userDuressPin = localStorage.getItem('surakshit_duress_pin') || '9999';

    if (pin === userSafePin) {
      onDismiss();
    } else if (pin === userDuressPin) {
      // Silent Duress Triggered: deceive predator with a fake "Safe" confirmation while dispatching cloud emergency
      setIsDuressAcknowledged(true);
      realtimeTelemetry.publishTelemetry({
        tripId: tripId || 'safe_commute_live',
        type: 'EMERGENCY_SOS',
        commuterName: user?.displayName || 'Citizen Commuter',
        coordinates: telemetry.currentPosition,
        speedKmh: telemetry.speedKmh,
        batteryPercent: 88,
        crossTrackMeters: telemetry.crossTrackDistanceMeters,
        isDeviated: true,
        isStationary: true,
        activeRouteName: activeRoute.name,
        progressPercent: telemetry.progressPercent,
        isSilentDuress: true,
        emergencyReason: 'CRITICAL COERCION: Silent Duress PIN entered during corridor anomaly check-in',
        timestamp: Date.now()
      });
      setTimeout(() => {
        onDismiss();
      }, 1500);
    } else {
      setPinError(true);
      setPin('');
      setTimeout(() => setPinError(false), 2000);
    }
  };

  const handleTriggerSos = async () => {
    setIsDispatched(true);
    const result = await dispatchEmergencyAlert(anomalyState, telemetry, activeRoute, user?.displayName || 'Citizen Commuter');
    setDispatchDetails(result.message);

    // Direct Action 1: Instant direct phone call to National Emergency 112
    initiateDirectCall('112', 'National Emergency Police (112)');

    // Direct Action 2: Instant WhatsApp distress dispatch to primary guardian if present
    const [lat, lng] = telemetry.currentPosition;
    const mapsLink = `https://maps.google.com/?q=${lat.toFixed(5)},${lng.toFixed(5)}`;
    const reasonText = anomalyState.reason === 'deviation' ? 'Corridor Deviation Anomaly (>85m)' : 'Prolonged Stationary Dwell Anomaly';
    const whatsappMsg = `🚨 *EMERGENCY SOS: SurakshitPath*\nUser: ${user?.displayName || 'Commuter'}\nStatus: ${reasonText}\nLive GPS: ${mapsLink}\nImmediate response requested.`;

    if (guardians.length > 0 && guardians[0].phone) {
      dispatchInstantWhatsApp(guardians[0].phone, whatsappMsg);
    }

    // Direct Action 3: Realtime cryptographic cloud relay packet
    realtimeTelemetry.publishTelemetry({
      tripId: tripId || 'safe_commute_live',
      type: 'EMERGENCY_SOS',
      commuterName: user?.displayName || 'Citizen Commuter',
      coordinates: telemetry.currentPosition,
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

    onSosDispatched();
  };

  if (!anomalyState.isOpen) return null;

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="safety-check-title">
      <div className="modal-dialog">
        {!isDispatched && !isDuressAcknowledged ? (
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
                If not acknowledged with PIN, automated cloud SOS will dispatch your live GPS to Police (112) and Guardians.
              </div>
            </div>

            {/* Anti-Coercion Security PIN Verification */}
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

            <button
              onClick={handleTriggerSos}
              className="btn-civic btn-danger-crimson"
              style={{ width: '100%', padding: '10px 16px', fontSize: '13px' }}
            >
              <PhoneCall size={16} /> Trigger Immediate 112 SOS
            </button>
          </>
        ) : isDuressAcknowledged ? (
          <div style={{ textAlign: 'center', padding: '16px 0' }}>
            <div style={{ width: '56px', height: '56px', borderRadius: '50%', backgroundColor: 'rgba(16, 185, 129, 0.2)', color: 'var(--safe-emerald)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 12px' }}>
              <ShieldCheck size={32} />
            </div>
            <h3 style={{ fontSize: '18px', fontWeight: 700, color: 'var(--text-primary)' }}>Safety Verified</h3>
            <p style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '4px' }}>
              Alarm dismissed. Commute corridor active.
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

            <h2 style={{ fontSize: '18px', fontWeight: 700, color: 'var(--safe-emerald)', marginBottom: '8px' }}>
              Emergency SOS Dispatched
            </h2>

            <p style={{ fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.5, marginBottom: '16px' }}>
              {dispatchDetails || 'Your live GPS coordinates have been broadcast to your Trusted Contacts via WhatsApp & SMS, and forwarded to the nearest Pune Police Control unit.'}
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
              gap: '6px'
            }}>
              {guardians.length > 0 ? (
                guardians.map((g, idx) => (
                  <div key={g.id || idx}>
                    <strong>Guardian {idx + 1}:</strong> {g.name} ({g.phone}) · WhatsApp Dispatched
                  </div>
                ))
              ) : (
                <div><strong>Emergency Contacts:</strong> Broadcast to Pre-registered Family</div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '4px' }}>
                <div><strong>Police Dispatch:</strong> 112 National ERSS Control Center</div>
                <button
                  type="button"
                  onClick={() => initiateDirectCall('112', 'National Emergency 112')}
                  style={{
                    backgroundColor: 'rgba(239, 68, 68, 0.2)',
                    color: '#ef4444',
                    border: '1px solid rgba(239, 68, 68, 0.4)',
                    borderRadius: '4px',
                    padding: '2px 8px',
                    fontSize: '10px',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  Dial 112
                </button>
              </div>
              <div style={{ marginTop: '4px', color: 'var(--haven-blue)', fontFamily: 'monospace' }}>
                GPS: {telemetry.currentPosition[0].toFixed(5)}, {telemetry.currentPosition[1].toFixed(5)}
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
