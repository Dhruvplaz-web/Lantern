import React, { useState, useEffect } from 'react';
import { 
  bleHardwareBridge, 
  KavachTelemetry,
  KAVACH_SERVICE_UUID 
} from '../../services/bleHardwareBridge';
import { 
  BluetoothConnected, 
  BluetoothOff, 
  ShieldAlert, 
  Sun, 
  Moon, 
  Battery, 
  Radio, 
  Zap, 
  Fingerprint, 
  CheckCircle2,
  Box,
  ExternalLink
} from 'lucide-react';

interface Props {
  onTriggerSos: (reason: string) => void;
  isOpen: boolean;
  onClose: () => void;
}

export const LanternHardwareCockpit: React.FC<Props> = ({
  onTriggerSos,
  isOpen,
  onClose
}) => {
  const [telemetry, setTelemetry] = useState<KavachTelemetry>(bleHardwareBridge.getTelemetry());
  const [isPairing, setIsPairing] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  useEffect(() => {
    // Listen for hardware alert triggers
    const unsubscribe = bleHardwareBridge.addAlertListener((type, data) => {
      setTelemetry(bleHardwareBridge.getTelemetry());
      if (type === 'hostile_decoupling') {
        const source = (data as { source?: string } | undefined)?.source;
        if (source === 'clasp_opened') {
          showToast('Breakaway clasp opened — 5-second SOS countdown started.');
        } else {
          showToast('Connection to your Kavach was lost — 15-second check-in started.');
        }
      } else if (type === 'hardware_squeeze_sos') {
        showToast('Kavach panic button held for 2 seconds — SOS countdown started.');
      } else if (type === 'dark_corridor_detected') {
        showToast(`🌙 Dark Corridor Alert: Ambient lighting dropped to ${data.lux} lux`);
      }
    });

    const interval = setInterval(() => {
      setTelemetry(bleHardwareBridge.getTelemetry());
    }, 1000);

    return () => {
      unsubscribe();
      clearInterval(interval);
    };
  }, [onTriggerSos]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 4000);
  };

  const handleToggleConnect = async () => {
    if (telemetry.isConnected) {
      bleHardwareBridge.disconnectCharm();
      setTelemetry(bleHardwareBridge.getTelemetry());
      showToast('Charm disconnected.');
    } else {
      setIsPairing(true);
      const paired = await bleHardwareBridge.connectCharm();
      setIsPairing(false);
      const nextTelemetry = bleHardwareBridge.getTelemetry();
      setTelemetry(nextTelemetry);
      if (paired) {
        showToast('Lantern Kavach charm paired over BLE.');
      } else {
        showToast(nextTelemetry.connectionError || 'Not connected: Bluetooth pairing failed or unsupported.');
      }
    }
  };

  const handleStartSimulation = () => {
    bleHardwareBridge.connectSimulatedCharm();
    setTelemetry(bleHardwareBridge.getTelemetry());
    showToast('SIMULATED mode active. No real hardware is connected.');
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="kavach-modal-title"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 2500,
        backgroundColor: 'rgba(0, 0, 0, 0.75)',
        backdropFilter: 'blur(10px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        animation: 'fadeIn 0.2s ease-out'
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '520px',
          backgroundColor: 'var(--surface-elevated)',
          border: '1px solid var(--border-subtle)',
          borderRadius: '16px',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.6)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden'
        }}
      >
        {/* Header */}
        <div style={{
          padding: '16px 20px',
          borderBottom: '1px solid var(--border-subtle)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          backgroundColor: 'rgba(255, 255, 255, 0.02)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{
              width: '36px',
              height: '36px',
              borderRadius: '8px',
              backgroundColor: 'rgba(59, 130, 246, 0.15)',
              border: '1px solid rgba(59, 130, 246, 0.4)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}>
              <Fingerprint size={20} color="var(--haven-blue)" />
            </div>
            <div>
              <h2 id="kavach-modal-title" style={{ fontSize: '15px', fontWeight: 700, margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span>Lantern Hardware Cockpit</span>
                <span className="brand-badge" style={{ fontSize: '9px', backgroundColor: 'rgba(59, 130, 246, 0.2)', color: 'var(--haven-blue)', borderColor: 'var(--haven-blue)' }}>
                  PATENT PENDING
                </span>
              </h2>
              <p style={{ fontSize: '11px', color: 'var(--text-muted)', margin: 0 }}>
                2.5cm × 1.5cm Smart Charm • BLE 5.3 Rolling Heartbeat Interlock
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="btn-civic"
            style={{ padding: '6px 12px', fontSize: '11px', minHeight: '36px' }}
          >
            ✕ Close
          </button>
        </div>

        {/* Status Toast */}
        {toastMessage && (
          <div style={{
            padding: '8px 16px',
            backgroundColor: 'rgba(245, 158, 11, 0.15)',
            borderBottom: '1px solid var(--accent-amber)',
            fontSize: '11px',
            fontWeight: 600,
            color: 'var(--accent-amber)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px'
          }}>
            <Zap size={13} />
            <span>{toastMessage}</span>
          </div>
        )}

        {/* Content Body */}
        <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px', maxHeight: '78vh', overflowY: 'auto' }}>
          {/* Permanent SIMULATED Warning Banner */}
          {telemetry.isSimulated && (
            <div style={{
              padding: '8px 12px',
              borderRadius: '8px',
              backgroundColor: 'rgba(245, 158, 11, 0.16)',
              border: '1px solid rgba(245, 158, 11, 0.5)',
              color: '#fbbf24',
              fontSize: '11px',
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px'
            }}>
              <span>SIMULATED MODE — Demo telemetry only. Provides no real hardware protection.</span>
              <span style={{
                padding: '2px 6px',
                borderRadius: '4px',
                backgroundColor: '#f59e0b',
                color: '#111827',
                fontSize: '9px',
                fontWeight: 800
              }}>
                SIMULATED
              </span>
            </div>
          )}

          {/* Hardware Connection Card */}
          <div style={{
            backgroundColor: 'var(--surface-card)',
            border: `1px solid ${telemetry.isConnected ? (telemetry.isSimulated ? 'rgba(245, 158, 11, 0.5)' : 'rgba(16, 185, 129, 0.4)') : 'var(--border-subtle)'}`,
            borderRadius: '12px',
            padding: '16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div style={{
                width: '42px',
                height: '42px',
                borderRadius: '50%',
                backgroundColor: telemetry.isConnected ? (telemetry.isSimulated ? 'rgba(245, 158, 11, 0.15)' : 'rgba(16, 185, 129, 0.15)') : 'rgba(239, 68, 68, 0.12)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}>
                {telemetry.isConnected ? <BluetoothConnected size={20} color={telemetry.isSimulated ? '#f59e0b' : 'var(--safe-emerald)'} /> : <BluetoothOff size={20} color="#f87171" />}
              </div>
              <div>
                <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span>
                    {telemetry.isConnected
                      ? telemetry.isSimulated
                        ? 'Kavach-01 (SIMULATED)'
                        : 'Kavach-01 Linked'
                      : 'Not connected'}
                  </span>
                  {telemetry.isConnected && !telemetry.isSimulated && (
                    <span style={{ fontSize: '10px', color: 'var(--safe-emerald)', fontWeight: 600 }}>• Active Sync</span>
                  )}
                  {telemetry.isConnected && telemetry.isSimulated && (
                    <span style={{ fontSize: '9px', padding: '1px 6px', borderRadius: '4px', backgroundColor: '#f59e0b', color: '#111827', fontWeight: 800 }}>
                      SIMULATED
                    </span>
                  )}
                </div>
                <div style={{ fontSize: '11px', color: telemetry.connectionError ? '#fca5a5' : 'var(--text-muted)' }}>
                  {telemetry.connectionError || `UUID: ${KAVACH_SERVICE_UUID.slice(0, 18)}...`}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {!telemetry.isConnected && (
                <button
                  onClick={handleStartSimulation}
                  className="btn-civic"
                  style={{
                    padding: '8px 12px',
                    fontSize: '11px',
                    fontWeight: 700,
                    borderRadius: '8px',
                    backgroundColor: 'rgba(245, 158, 11, 0.12)',
                    color: '#fbbf24',
                    borderColor: 'rgba(245, 158, 11, 0.45)',
                    minHeight: '40px'
                  }}
                >
                  Start Demo Simulation
                </button>
              )}
              <button
                onClick={handleToggleConnect}
                disabled={isPairing}
                className="btn-civic"
                style={{
                  padding: '8px 14px',
                  fontSize: '11px',
                  fontWeight: 700,
                  borderRadius: '8px',
                  backgroundColor: telemetry.isConnected ? 'rgba(239, 68, 68, 0.15)' : 'rgba(16, 185, 129, 0.15)',
                  color: telemetry.isConnected ? '#f87171' : '#34d399',
                  borderColor: telemetry.isConnected ? '#ef4444' : '#10b981',
                  minHeight: '40px'
                }}
              >
                {isPairing ? 'Pairing...' : telemetry.isConnected ? 'Disconnect' : 'Pair Charm'}
              </button>
            </div>
          </div>

          {/* Telemetry Metrics Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px' }}>
            {/* Battery */}
            <div style={{
              backgroundColor: 'var(--surface-card)',
              padding: '12px',
              borderRadius: '10px',
              border: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: '4px'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '10px', color: 'var(--text-muted)', fontWeight: 600 }}>
                <Battery size={13} color="var(--safe-emerald)" />
                <span>BATTERY</span>
              </div>
              <div style={{ fontSize: '16px', fontWeight: 800, color: 'var(--text-primary)' }}>
                {telemetry.isConnected ? `${telemetry.batteryPercent}%` : '--'}
              </div>
              <div style={{ fontSize: '9px', color: 'var(--text-muted)' }}>CR1632 Coin Cell</div>
            </div>

            {/* Signal RSSI */}
            <div style={{
              backgroundColor: 'var(--surface-card)',
              padding: '12px',
              borderRadius: '10px',
              border: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: '4px'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '10px', color: 'var(--text-muted)', fontWeight: 600 }}>
                <Radio size={13} color="var(--haven-blue)" />
                <span>SIGNAL (RSSI)</span>
              </div>
              <div style={{ fontSize: '16px', fontWeight: 800, color: 'var(--text-primary)' }}>
                {telemetry.isConnected ? `${telemetry.rssiDbm} dBm` : '--'}
              </div>
              <div style={{ fontSize: '9px', color: 'var(--safe-emerald)' }}>Excellent Range</div>
            </div>

            {/* Ambient Lux */}
            <div style={{
              backgroundColor: 'var(--surface-card)',
              padding: '12px',
              borderRadius: '10px',
              border: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: '4px'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '10px', color: 'var(--text-muted)', fontWeight: 600 }}>
                {telemetry.ambientLux >= 15 ? <Sun size={13} color="var(--accent-amber)" /> : <Moon size={13} color="#818cf8" />}
                <span>LIGHT SENSOR</span>
              </div>
              <div style={{ fontSize: '16px', fontWeight: 800, color: telemetry.ambientLux < 5 ? '#f87171' : 'var(--text-primary)' }}>
                {telemetry.isConnected ? `${telemetry.ambientLux} lux` : '--'}
              </div>
              <div style={{ fontSize: '9px', color: telemetry.ambientLux < 5 ? '#f87171' : 'var(--text-muted)' }}>
                {telemetry.ambientLux < 5 ? 'Dangerously Dark' : 'Adequately Lit'}
              </div>
            </div>
          </div>

          {/* Interactive Hardware Demonstration Controls */}
          <div style={{
            backgroundColor: 'rgba(255, 255, 255, 0.02)',
            border: '1px solid var(--border-subtle)',
            borderRadius: '12px',
            padding: '14px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px'
          }}>
            <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Zap size={14} color="var(--accent-amber)" />
              <span>Interactive Hardware Attack &amp; Trigger Demonstrator</span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              {/* Trigger 1: Hostile Decoupling Snatch */}
              <button
                onClick={() => bleHardwareBridge.simulateHostileDecoupling()}
                className="btn-civic"
                style={{
                  padding: '10px 12px',
                  backgroundColor: 'rgba(239, 68, 68, 0.12)',
                  borderColor: 'rgba(239, 68, 68, 0.4)',
                  color: '#fca5a5',
                  borderRadius: '8px',
                  fontSize: '11px',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  minHeight: '44px'
                }}
              >
                <ShieldAlert size={14} color="#ef4444" />
                <span>Simulate Snatch / Decoupling</span>
              </button>

              {/* Trigger 2: Concealed Hardware Squeeze */}
              <button
                onClick={() => bleHardwareBridge.simulateHardwareSqueezeSos()}
                className="btn-civic"
                style={{
                  padding: '10px 12px',
                  backgroundColor: 'rgba(245, 158, 11, 0.12)',
                  borderColor: 'rgba(245, 158, 11, 0.4)',
                  color: 'var(--accent-amber)',
                  borderRadius: '8px',
                  fontSize: '11px',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  minHeight: '44px'
                }}
              >
                <Fingerprint size={14} color="var(--accent-amber)" />
                <span>Simulate Pocket Squeeze SOS</span>
              </button>
            </div>

            {/* Lux slider simulation */}
            <div style={{ marginTop: '4px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10.5px', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                <span>Simulate Ambient Illumination (Lux)</span>
                <span className="mono-num" style={{ fontWeight: 700, color: telemetry.ambientLux < 5 ? '#f87171' : 'var(--text-primary)' }}>
                  {telemetry.ambientLux} lux
                </span>
              </div>
              <input
                type="range"
                min="0"
                max="100"
                value={telemetry.ambientLux}
                onChange={(e) => bleHardwareBridge.setAmbientLux(parseInt(e.target.value, 10))}
                style={{ width: '100%', accentColor: telemetry.ambientLux < 5 ? '#ef4444' : '#f59e0b', cursor: 'pointer' }}
              />
            </div>
          </div>

          {/* Interactive 3D Concept Explorer Link */}
          <a
            href="/kavach"
            data-testid="kavach-3d-explorer-link"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
              padding: '10px 14px',
              borderRadius: '10px',
              backgroundColor: 'rgba(59, 130, 246, 0.12)',
              border: '1px solid rgba(59, 130, 246, 0.4)',
              color: '#93c5fd',
              textDecoration: 'none',
              fontSize: '12px',
              fontWeight: 700,
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
              <Box size={15} aria-hidden="true" />
              <span>Open Lantern Kavach 3D Concept Explorer</span>
            </span>
            <ExternalLink size={13} aria-hidden="true" />
          </a>

          {/* Patent Novelty Claims Summary */}
          <div style={{
            padding: '12px 14px',
            backgroundColor: 'var(--surface-card)',
            borderRadius: '10px',
            border: '1px solid var(--border-subtle)',
            fontSize: '10.5px',
            color: 'var(--text-secondary)',
            lineHeight: 1.5
          }}>
            <div style={{ fontWeight: 700, color: 'var(--text-primary)', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <CheckCircle2 size={13} color="var(--safe-emerald)" />
              <span>Concept Specification: Breakaway Clasp &amp; Panic Interlock</span>
            </div>
            <div>
              When paired over BLE, a 2-second panic button hold or opened breakaway clasp starts a cancellable 5-second SOS countdown; a silent lost BLE connection triggers a 15-second &ldquo;Are you safe?&rdquo; check-in to reduce false alarms. Prototype firmware is unverified on physical nRF52840 hardware.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
