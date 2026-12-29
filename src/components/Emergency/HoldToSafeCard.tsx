import React, { useEffect, useReducer, useRef } from 'react';
import { ShieldAlert, PhoneCall, XCircle } from 'lucide-react';
import {
  HOLD_ARM_MS,
  INITIAL_HOLD_TO_SAFE_STATE,
  holdToSafeReducer,
} from './holdToSafeMachine';

interface HoldToSafeCardProps {
  onAlertReady?: () => void;
}

/**
 * Pilot-flagged opt-in Hold-to-Safe discreet trigger.
 * Stays OFF (`FEATURES.holdToSafe === false`) until real Android phone night QA passes.
 */
export const HoldToSafeCard: React.FC<HoldToSafeCardProps> = ({ onAlertReady }) => {
  const [state, dispatch] = useReducer(holdToSafeReducer, INITIAL_HOLD_TO_SAFE_STATE);
  const armTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notifiedCountRef = useRef(0);

  const clearArmTimer = () => {
    if (armTimerRef.current) {
      clearTimeout(armTimerRef.current);
      armTimerRef.current = null;
    }
  };

  // Start / cancel the hold arming timer
  useEffect(() => {
    if (state.phase === 'holding') {
      armTimerRef.current = setTimeout(() => {
        dispatch({ type: 'HOLD_COMPLETE' });
      }, HOLD_ARM_MS);
    } else {
      clearArmTimer();
    }
    return clearArmTimer;
  }, [state.phase]);

  // Countdown tick timer
  useEffect(() => {
    if (state.phase !== 'countdown') return;
    const interval = setInterval(() => dispatch({ type: 'TICK' }), 1000);
    return () => clearInterval(interval);
  }, [state.phase]);

  // Cancel accidental holds on blur / backgrounding / Escape
  useEffect(() => {
    const onBlur = () => dispatch({ type: 'BLUR' });
    const onVis = () => {
      if (document.hidden) dispatch({ type: 'VISIBILITY_HIDDEN' });
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && (state.phase === 'holding' || state.phase === 'countdown')) {
        dispatch({ type: 'CANCEL_COUNTDOWN' });
      }
    };
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('keydown', onKey);
    };
  }, [state.phase]);

  // Fire optional callback strictly once per completed countdown
  useEffect(() => {
    if (state.phase === 'alert_ready' && state.triggeredCount > notifiedCountRef.current) {
      notifiedCountRef.current = state.triggeredCount;
      onAlertReady?.();
    }
  }, [state.phase, state.triggeredCount, onAlertReady]);

  const startHold = () => dispatch({ type: 'HOLD_START' });
  const endHold = () => dispatch({ type: 'RELEASE' });
  const cancelHold = () => dispatch({ type: 'POINTER_CANCEL' });

  return (
    <div
      data-testid="hold-to-safe-card"
      style={{
        marginTop: '12px',
        padding: '12px',
        borderRadius: '12px',
        backgroundColor: 'rgba(15, 23, 42, 0.72)',
        border: '1px solid rgba(148, 163, 184, 0.25)',
      }}
    >
      <div style={{ fontSize: '12px', fontWeight: 800, color: '#f8fafc', display: 'flex', alignItems: 'center', gap: '6px' }}>
        <ShieldAlert size={15} color="#f59e0b" /> Hold-to-Safe (Pilot)
      </div>
      <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '4px', lineHeight: 1.4 }}>
        Optional trigger that keeps a 10 s cancel window. Never places an automatic police call or silent SMS.
      </div>

      {state.phase === 'idle' || state.phase === 'holding' ? (
        <button
          type="button"
          data-testid="hold-to-safe-btn"
          aria-pressed={state.phase === 'holding'}
          onPointerDown={startHold}
          onPointerUp={endHold}
          onPointerCancel={cancelHold}
          onPointerLeave={cancelHold}
          onKeyDown={(e) => {
            if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
              e.preventDefault();
              startHold();
            }
          }}
          onKeyUp={(e) => {
            if (e.key === ' ' || e.key === 'Enter') {
              e.preventDefault();
              endHold();
            }
          }}
          style={{
            marginTop: '10px',
            width: '100%',
            minHeight: '48px',
            borderRadius: '10px',
            border: `1.5px solid ${state.phase === 'holding' ? '#f59e0b' : 'rgba(245, 158, 11, 0.5)'}`,
            backgroundColor: state.phase === 'holding' ? 'rgba(245, 158, 11, 0.28)' : 'rgba(245, 158, 11, 0.12)',
            color: '#fef3c7',
            fontWeight: 800,
            fontSize: '13px',
            cursor: 'pointer',
            touchAction: 'none',
            userSelect: 'none',
          }}
        >
          {state.phase === 'holding' ? 'Keep holding to arm 10 s countdown…' : 'Hold 1.2 s to arm alert countdown'}
        </button>
      ) : state.phase === 'countdown' ? (
        <div
          data-testid="hold-to-safe-countdown"
          style={{
            marginTop: '10px',
            padding: '10px',
            borderRadius: '10px',
            backgroundColor: 'rgba(220, 38, 38, 0.2)',
            border: '1.5px solid #ef4444',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
          }}
        >
          <span style={{ fontSize: '13px', fontWeight: 800, color: '#fecaca', fontVariantNumeric: 'tabular-nums' }}>
            Alert options ready in {state.secondsRemaining} s
          </span>
          <button
            type="button"
            onClick={() => dispatch({ type: 'CANCEL_COUNTDOWN' })}
            className="btn-civic"
            style={{ minHeight: '40px', padding: '0 10px', fontSize: '12px', fontWeight: 800 }}
          >
            <XCircle size={14} /> Cancel
          </button>
        </div>
      ) : (
        <div
          data-testid="hold-to-safe-ready"
          style={{
            marginTop: '10px',
            padding: '10px',
            borderRadius: '10px',
            backgroundColor: 'rgba(220, 38, 38, 0.22)',
            border: '1.5px solid #ef4444',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          <div style={{ fontSize: '12px', fontWeight: 700, color: '#fecaca' }}>
            Countdown finished — tap Call 112 or send your WhatsApp/SMS alert above. Nothing was sent automatically.
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <a
              href="tel:112"
              className="btn-civic btn-danger-crimson"
              style={{ flex: 1, minHeight: '44px', justifyContent: 'center', textDecoration: 'none', fontWeight: 800 }}
            >
              <PhoneCall size={15} /> Call 112
            </a>
            <button
              type="button"
              onClick={() => dispatch({ type: 'RESET' })}
              className="btn-civic"
              style={{ minHeight: '44px', padding: '0 12px', fontSize: '12px', fontWeight: 700 }}
            >
              Reset
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default HoldToSafeCard;
