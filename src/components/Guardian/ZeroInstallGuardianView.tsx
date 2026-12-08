import React, { useState } from 'react';
import { RouteOption, TelemetryState } from '../../types/routing';
import { initiateDirectCall } from '../../services/directActionService';
import {
  Phone,
  PhoneCall,
  ArrowLeft,
  WifiOff,
  AlertTriangle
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
  commuterName,
  commuterPhone,
  onExitTracking
}) => {
  const [callInitiated, setCallInitiated] = useState(false);
  const [policeInitiated, setPoliceInitiated] = useState(false);

  const hasValidCommuterPhone = Boolean(commuterPhone && commuterPhone.trim().length > 0);

  const handleCallCommuter = () => {
    if (!hasValidCommuterPhone || !commuterPhone) return;
    setCallInitiated(true);
    initiateDirectCall(commuterPhone, `${commuterName || 'Commuter'} Mobile`);
    setTimeout(() => setCallInitiated(false), 3000);
  };

  const handleTriggerPolice112 = () => {
    setPoliceInitiated(true);
    initiateDirectCall('112', 'National Emergency Police (112)');
    setTimeout(() => setPoliceInitiated(false), 3000);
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
        maxWidth: '720px',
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
              type="button"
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
            <div style={{ fontSize: '15px', fontWeight: 800 }}>
              SurakshitPath Guardian Portal
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span>Session: <strong className="mono-num">{tripId || 'unavailable'}</strong></span>
              <span>•</span>
              <span style={{ display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--accent-amber)' }}>
                <WifiOff size={11} />
                <strong>Unavailable</strong>
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Unavailable Notice */}
      <div style={{
        maxWidth: '720px',
        width: '100%',
        margin: '24px auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '16px'
      }}>
        <div
          role="alert"
          style={{
            backgroundColor: 'rgba(245, 158, 11, 0.14)',
            border: '1.5px solid var(--accent-amber)',
            borderRadius: 'var(--radius-lg)',
            padding: '20px',
            display: 'flex',
            alignItems: 'flex-start',
            gap: '14px'
          }}
        >
          <AlertTriangle size={24} color="var(--accent-amber)" style={{ flexShrink: 0, marginTop: '2px' }} />
          <div>
            <div style={{ fontSize: '15px', fontWeight: 800, color: 'var(--text-primary)', marginBottom: '6px' }}>
              Live tracking is not available yet
            </div>
            <div style={{ fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              Real-time guardian telemetry streaming is currently disabled. No cached or simulated commuter coordinates are displayed here. Ask the commuter to share a one-time map link directly or call them below.
            </div>
          </div>
        </div>

        {/* One-Tap Emergency Actions */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: '12px'
        }}>
          <button
            type="button"
            onClick={handleCallCommuter}
            disabled={!hasValidCommuterPhone}
            className="btn-civic btn-primary-amber"
            style={{
              padding: '14px 18px',
              fontSize: '13px',
              fontWeight: 800,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              opacity: hasValidCommuterPhone ? 1 : 0.45,
              cursor: hasValidCommuterPhone ? 'pointer' : 'not-allowed'
            }}
            title={hasValidCommuterPhone ? `Call ${commuterPhone}` : 'No commuter phone number provided'}
          >
            <Phone size={16} />
            <span>
              {!hasValidCommuterPhone
                ? 'No Commuter Phone'
                : callInitiated
                  ? 'Calling Commuter...'
                  : 'Call Commuter'}
            </span>
          </button>

          <button
            type="button"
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
            <span>{policeInitiated ? 'Calling Police 112...' : 'Call Police 112'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default ZeroInstallGuardianView;
