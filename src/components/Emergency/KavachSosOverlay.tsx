import React, { useEffect, useState } from 'react';
import { PhoneCall, ShieldCheck, AlertTriangle, Radio, Share2, X, RefreshCw } from 'lucide-react';
import { kavachSosController, KavachSosState } from '../../services/kavachSosController';
import { locationShareService, LocationShareSession } from '../../services/locationShareService';

interface Props {
  onStartSharing: () => void;
}

/**
 * Full-screen overlay for Kavach panic button alerts (Batch 1).
 * Mounted globally in App.tsx so it works even when the hardware screen is closed.
 * Never claims alerts were sent/delivered unless locationShareService.setSos(true) returned true,
 * and never claims police are messaged.
 */
export const KavachSosOverlay: React.FC<Props> = ({ onStartSharing }) => {
  const [state, setState] = useState<KavachSosState>(() => kavachSosController.getState());
  const [share, setShare] = useState<LocationShareSession>(() => locationShareService.getSession());
  const [minimized, setMinimized] = useState(false);

  useEffect(() => kavachSosController.subscribe(setState), []);
  useEffect(() => locationShareService.subscribe(setShare), []);

  useEffect(() => {
    if (state.phase === 'idle') setMinimized(false);
  }, [state.phase]);

  // Poll for guardian "I'm responding" reply while SOS is active on the server.
  useEffect(() => {
    if (state.phase !== 'sent' || !share.isActive) return;
    void locationShareService.pollGuardianReply();
    const timer = setInterval(() => {
      void locationShareService.pollGuardianReply();
    }, 10_000);
    return () => clearInterval(timer);
  }, [state.phase, share.isActive]);

  if (state.phase === 'idle') return null;

  const isDanger = state.phase === 'countdown' || state.phase === 'retrying' || state.phase === 'sending';
  const isConnectionLost = state.phase === 'countdown' && state.triggerKind === 'connection_lost';
  const isClaspOpened = state.phase === 'countdown' && state.triggerKind === 'clasp_opened';
  const isSent = state.phase === 'sent';
  const isInactive = state.phase === 'no_active_share';

  const handleStartSharingClick = () => {
    kavachSosController.cancel();
    onStartSharing();
  };

  const handleShareLinkClick = () => {
    setMinimized(true);
    onStartSharing();
  };

  const pushAccepted = share.lastPushAccepted;
  const guardianReplyTime = share.guardianRespondingAt > 0
    ? new Date(share.guardianRespondingAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : null;

  if (minimized && isSent) {
    return (
      <button
        type="button"
        onClick={() => setMinimized(false)}
        data-testid="kavach-sos-minimized"
        style={{
          position: 'fixed',
          top: '12px',
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 10000,
          padding: '8px 14px',
          borderRadius: '999px',
          border: '1px solid #10b981',
          backgroundColor: 'rgba(16, 40, 30, 0.96)',
          color: '#6ee7b7',
          fontSize: '12px',
          fontWeight: 800,
          cursor: 'pointer',
          boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
        }}
      >
        SOS active · Tap to reopen{guardianReplyTime ? ' · Guardian responding' : ''}
      </button>
    );
  }

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-live="assertive"
      data-testid="kavach-sos-overlay"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10000,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px 20px',
        background: isSent
          ? 'rgba(16, 40, 30, 0.96)'
          : isInactive || isConnectionLost
          ? 'rgba(30, 24, 14, 0.96)'
          : 'rgba(42, 10, 14, 0.96)',
        backdropFilter: 'blur(10px)',
        color: '#f8fafc',
        textAlign: 'center',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '420px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '18px',
        }}
      >
        {/* Phase Icon / Countdown Ring */}
        {state.phase === 'countdown' && (
          <div
            data-testid="kavach-countdown-value"
            style={{
              width: '116px',
              height: '116px',
              borderRadius: '50%',
              border: `6px solid ${isConnectionLost ? '#f59e0b' : '#ef4444'}`,
              backgroundColor: isConnectionLost ? 'rgba(245, 158, 11, 0.18)' : 'rgba(239, 68, 68, 0.2)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '52px',
              fontWeight: 900,
              color: isConnectionLost ? '#fde68a' : '#fecaca',
              lineHeight: 1,
            }}
          >
            {state.secondsLeft}
          </div>
        )}

        {isSent && (
          <div
            style={{
              width: '72px',
              height: '72px',
              borderRadius: '50%',
              backgroundColor: 'rgba(16, 185, 129, 0.2)',
              border: '2px solid #10b981',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <ShieldCheck size={36} color="#34d399" aria-hidden="true" />
          </div>
        )}

        {(isInactive || state.phase === 'retrying') && (
          <div
            style={{
              width: '72px',
              height: '72px',
              borderRadius: '50%',
              backgroundColor: 'rgba(245, 158, 11, 0.2)',
              border: '2px solid #f59e0b',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <AlertTriangle size={36} color="#fbbf24" aria-hidden="true" />
          </div>
        )}

        {(state.phase === 'sending' || state.phase === 'clearing') && (
          <div
            style={{
              width: '72px',
              height: '72px',
              borderRadius: '50%',
              backgroundColor: 'rgba(239, 68, 68, 0.2)',
              border: '2px solid #ef4444',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Radio size={36} color="#fca5a5" aria-hidden="true" />
          </div>
        )}

        {/* Headline + Copy */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <h2 style={{ margin: 0, fontSize: '24px', fontWeight: 800, letterSpacing: '-0.02em' }}>
            {isConnectionLost && 'Are you safe?'}
            {isClaspOpened && 'Breakaway clasp opened'}
            {state.phase === 'countdown' && !isConnectionLost && !isClaspOpened && 'Kavach SOS triggered'}
            {state.phase === 'sending' && 'Sending alert…'}
            {state.phase === 'sent' && 'SOS flagged on your live share'}
            {state.phase === 'retrying' && 'Not sent yet'}
            {state.phase === 'no_active_share' && 'No one has been alerted'}
            {state.phase === 'clearing' && 'Clearing SOS…'}
          </h2>

          <p style={{ margin: 0, fontSize: '14px', lineHeight: 1.5, color: '#cbd5e1' }}>
            {isConnectionLost &&
              (state.isSharingActive
                ? `Connection to your Kavach was lost (it may be out of range or have a flat battery). Flagging SOS on your live share in ${state.secondsLeft} second${state.secondsLeft === 1 ? '' : 's'} unless you cancel.`
                : `Connection to your Kavach was lost (it may be out of range or have a flat battery). Live sharing is not active — in ${state.secondsLeft} second${state.secondsLeft === 1 ? '' : 's'} you will be prompted to start sharing or call 112.`)}
            {state.phase === 'countdown' && !isConnectionLost &&
              (state.isSharingActive
                ? `Flagging SOS on your active live share in ${state.secondsLeft} second${state.secondsLeft === 1 ? '' : 's'}. Tap Cancel if this was accidental.`
                : `Live sharing is not active. In ${state.secondsLeft} second${state.secondsLeft === 1 ? '' : 's'} you will be prompted to start sharing or call 112.`)}
            {state.phase === 'sending' &&
              'Waiting for the Surakshit Path server to confirm your SOS flag.'}
            {state.phase === 'sent' &&
              (typeof pushAccepted === 'number'
                ? pushAccepted > 0
                  ? `Alert sent to ${pushAccepted} guardian phone${pushAccepted === 1 ? '' : 's'} (accepted by the push service, not confirmed read). Police are not messaged automatically — use Call 112 if you need emergency services.`
                  : 'Alert sent to 0 guardian phones. No guardian phone has push alerts turned on for this link — share the link below or call 112.'
                : 'The server confirmed SOS is active on your live share. Police are not messaged automatically — use Call 112 if you need emergency services.')}
            {state.phase === 'retrying' &&
              `The server has not confirmed your SOS alert yet (attempt ${state.attempts}). Retrying every 5 seconds. Use Call 112 if you need urgent help.`}
            {state.phase === 'no_active_share' &&
              'Live location sharing is not active, so no guardian could be alerted. Start sharing your location or call 112.'}
            {state.phase === 'clearing' &&
              'Updating your active live share to clear the SOS flag.'}
          </p>

          {state.clearError && (
            <div
              role="alert"
              style={{
                marginTop: '4px',
                padding: '8px 12px',
                borderRadius: '8px',
                backgroundColor: 'rgba(239, 68, 68, 0.2)',
                border: '1px solid #ef4444',
                fontSize: '12px',
                color: '#fecaca',
              }}
            >
              {state.clearError}
            </div>
          )}

          {isSent && guardianReplyTime && (
            <div
              role="status"
              data-testid="kavach-guardian-responding"
              style={{
                marginTop: '6px',
                padding: '10px 12px',
                borderRadius: '10px',
                backgroundColor: 'rgba(16, 185, 129, 0.22)',
                border: '1px solid #10b981',
                fontSize: '13px',
                fontWeight: 700,
                color: '#a7f3d0',
              }}
            >
              {share.guardianRespondingLabel || 'A guardian'} tapped &quot;I&apos;m responding&quot; ({guardianReplyTime}).
            </div>
          )}
        </div>

        {/* Actions */}
        <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '6px' }}>
          {state.phase === 'countdown' && (
            <button
              type="button"
              data-testid="kavach-cancel-btn"
              onClick={() => kavachSosController.cancel()}
              style={{
                width: '100%',
                minHeight: '58px',
                borderRadius: '12px',
                border: '2px solid #f8fafc',
                backgroundColor: '#f8fafc',
                color: '#0f172a',
                fontSize: '18px',
                fontWeight: 800,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
              }}
            >
              <X size={22} aria-hidden="true" />
              <span>{isConnectionLost ? "Cancel — I'm safe" : 'Cancel'}</span>
            </button>
          )}

          {isSent && pushAccepted === 0 && (
            <button
              type="button"
              data-testid="kavach-share-link-btn"
              onClick={handleShareLinkClick}
              style={{
                width: '100%',
                minHeight: '50px',
                borderRadius: '12px',
                border: '1px solid #f59e0b',
                backgroundColor: '#f59e0b',
                color: '#0f172a',
                fontSize: '15px',
                fontWeight: 800,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
              }}
            >
              <Share2 size={18} aria-hidden="true" />
              <span>Share the tracking link</span>
            </button>
          )}

          {isInactive && (
            <button
              type="button"
              data-testid="kavach-start-sharing-btn"
              onClick={handleStartSharingClick}
              style={{
                width: '100%',
                minHeight: '52px',
                borderRadius: '12px',
                border: '1px solid #f59e0b',
                backgroundColor: '#f59e0b',
                color: '#0f172a',
                fontSize: '15px',
                fontWeight: 800,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
              }}
            >
              <Share2 size={18} aria-hidden="true" />
              <span>Start sharing</span>
            </button>
          )}

          {state.phase === 'retrying' && (
            <button
              type="button"
              onClick={() => kavachSosController.retryNow()}
              style={{
                width: '100%',
                minHeight: '46px',
                borderRadius: '10px',
                border: '1px solid rgba(245, 158, 11, 0.7)',
                backgroundColor: 'rgba(245, 158, 11, 0.16)',
                color: '#fde68a',
                fontSize: '14px',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
              }}
            >
              <RefreshCw size={16} aria-hidden="true" />
              <span>Retry now</span>
            </button>
          )}

          <a
            href="tel:112"
            data-testid="kavach-call-112"
            style={{
              width: '100%',
              minHeight: '52px',
              borderRadius: '12px',
              border: isDanger ? '1px solid rgba(248, 113, 113, 0.7)' : '1px solid #ef4444',
              backgroundColor: isInactive || isSent ? '#dc2626' : 'rgba(220, 38, 38, 0.25)',
              color: '#ffffff',
              fontSize: '15px',
              fontWeight: 800,
              textDecoration: 'none',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              boxSizing: 'border-box',
            }}
          >
            <PhoneCall size={18} aria-hidden="true" />
            <span>Call 112</span>
          </a>

          {(isSent || state.phase === 'retrying' || state.phase === 'sending') && (
            <button
              type="button"
              data-testid="kavach-im-safe-btn"
              onClick={() => void kavachSosController.markSafe()}
              style={{
                width: '100%',
                minHeight: '50px',
                borderRadius: '12px',
                border: '1px solid rgba(16, 185, 129, 0.7)',
                backgroundColor: isSent ? '#10b981' : 'rgba(16, 185, 129, 0.16)',
                color: isSent ? '#052e16' : '#6ee7b7',
                fontSize: '15px',
                fontWeight: 800,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
              }}
            >
              <ShieldCheck size={18} aria-hidden="true" />
              <span>I&apos;m safe</span>
            </button>
          )}

          {isSent && pushAccepted === 0 && (
            <button
              type="button"
              data-testid="kavach-share-link-btn"
              onClick={handleShareLinkClick}
              style={{
                width: '100%',
                minHeight: '50px',
                borderRadius: '12px',
                border: '1px solid #f59e0b',
                backgroundColor: '#f59e0b',
                color: '#0f172a',
                fontSize: '15px',
                fontWeight: 800,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
              }}
            >
              <Share2 size={18} aria-hidden="true" />
              <span>Share the tracking link</span>
            </button>
          )}

          {isInactive && (
            <button
              type="button"
              onClick={() => kavachSosController.cancel()}
              style={{
                width: '100%',
                minHeight: '42px',
                borderRadius: '10px',
                border: '1px solid rgba(255, 255, 255, 0.22)',
                backgroundColor: 'transparent',
                color: '#cbd5e1',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Dismiss
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default KavachSosOverlay;
