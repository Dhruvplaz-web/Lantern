import React, { useState } from 'react';
import { RouteOption } from '../../types/routing';
import { PuneLocation } from '../../services/geocodingService';
import { dispatchInstantWhatsApp } from '../../services/directActionService';
import { ShieldCheck, Share2, Copy, Check, MessageSquare, X } from 'lucide-react';

interface Props {
  isOpen: boolean;
  activeRoute: RouteOption;
  origin: PuneLocation;
  destination: PuneLocation;
  tripId?: string;
  onClose: () => void;
}

export const RouteShareModal: React.FC<Props> = ({
  isOpen,
  activeRoute,
  origin,
  destination,
  tripId,
  onClose
}) => {
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const originUrl = typeof window !== 'undefined' ? window.location.origin : '';
  const effectiveTripId = tripId || 'tr_89f2a41d';
  const liveTrackingUrl = `${originUrl}/?mode=track&trip=${effectiveTripId}`;
  const safetySummary = activeRoute.isOfflineSynthetic || activeRoute.hasSafetyScore === false
    ? 'Safety unknown'
    : `Safety Score: ${activeRoute.safetyScore}/100 | Illumination: ${Math.round(activeRoute.factors.lighting * 100)}%`;
  const shareText = `🛡️ Lantern Night Route:
Traveling from ${origin.name} to ${destination.name} via ${activeRoute.name}.
${safetySummary}
Route Link: ${liveTrackingUrl}`;

  const handleCopyLink = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(liveTrackingUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleWhatsAppShare = () => {
    dispatchInstantWhatsApp(undefined, shareText);
  };

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="share-pass-title">
      <div className="modal-dialog" style={{ maxWidth: '420px', textAlign: 'left' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <div style={{
              width: '28px',
              height: '28px',
              borderRadius: '6px',
              backgroundColor: 'rgba(245, 158, 11, 0.15)',
              color: 'var(--accent-amber)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}>
              <Share2 size={16} />
            </div>
            <h2 id="share-pass-title" style={{ fontSize: '16px', fontWeight: 700, margin: 0 }}>
              Share Safe Route Pass
            </h2>
          </div>

          <button onClick={onClose} className="btn-civic" style={{ padding: '4px', border: 'none' }} title="Close">
            <X size={16} />
          </button>
        </div>

        {/* Safety Pass Card Preview */}
        <div style={{
          backgroundColor: 'var(--surface-card)',
          border: '1px solid var(--border-subtle)',
          borderRadius: '10px',
          padding: '14px',
          marginBottom: '14px',
          position: 'relative',
          overflow: 'hidden'
        }}>
          {/* Subtle Accent Glow */}
          <div style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            height: '3px',
            backgroundColor: activeRoute.hasSafetyScore !== false && !activeRoute.isOfflineSynthetic
              ? (activeRoute.safetyScore >= 70 ? 'var(--safe-emerald)' : 'var(--accent-amber)')
              : 'var(--border-subtle)'
          }} />

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <div>
              <div style={{ fontSize: '10px', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                LANTERN ROUTE SUMMARY
              </div>
              <div style={{ fontSize: '14px', fontWeight: 800, color: 'var(--text-primary)', marginTop: '2px' }}>
                {activeRoute.name}
              </div>
            </div>

            <div style={{
              backgroundColor: activeRoute.hasSafetyScore !== false && !activeRoute.isOfflineSynthetic
                ? (activeRoute.safetyScore >= 70 ? 'rgba(16, 185, 129, 0.15)' : 'rgba(245, 158, 11, 0.15)')
                : 'rgba(148, 163, 184, 0.15)',
              color: activeRoute.hasSafetyScore !== false && !activeRoute.isOfflineSynthetic
                ? (activeRoute.safetyScore >= 70 ? 'var(--safe-emerald)' : 'var(--accent-amber)')
                : 'var(--text-muted)',
              padding: '4px 8px',
              borderRadius: '6px',
              fontSize: '12px',
              fontWeight: 800,
              display: 'flex',
              alignItems: 'center',
              gap: '4px'
            }}>
              <ShieldCheck size={14} />
              <span>{activeRoute.hasSafetyScore !== false && !activeRoute.isOfflineSynthetic ? `${activeRoute.safetyScore}/100` : 'Unknown'}</span>
            </div>
          </div>

          <div style={{ margin: '12px 0', fontSize: '11px', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
            <div><strong>From:</strong> {origin.name}</div>
            <div><strong>To:</strong> {destination.name}</div>
            <div><strong>Distance / Time:</strong> {(activeRoute.distanceMeters / 1000).toFixed(1)} km · {activeRoute.durationMinutes} min</div>
          </div>

          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            borderTop: '1px solid var(--border-subtle)',
            paddingTop: '8px',
            fontSize: '10px',
            color: 'var(--text-muted)'
          }}>
            <span>{activeRoute.hasSafetyScore === false ? 'Lit data: Unknown' : `Illumination: ${Math.round(activeRoute.factors.lighting * 100)}%`}</span>
            <span>Distance: {(activeRoute.distanceMeters / 1000).toFixed(1)} km</span>
          </div>
        </div>

        <div style={{ fontSize: '11px', lineHeight: 1.4, color: '#fde68a', backgroundColor: 'rgba(245, 158, 11, 0.10)', border: '1px solid rgba(245, 158, 11, 0.35)', borderRadius: '8px', padding: '8px 10px', marginBottom: '12px' }}>
          Opening WhatsApp does not send anything automatically — you must <strong>tap Send</strong> inside WhatsApp. Web tracking stops when your phone locks or you switch apps.
        </div>

        {/* Share Action Buttons */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <button
            onClick={handleWhatsAppShare}
            className="btn-civic"
            style={{
              width: '100%',
              padding: '10px',
              backgroundColor: '#25D366',
              color: '#000',
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              borderRadius: '8px'
            }}
          >
            <MessageSquare size={16} /> Share via WhatsApp (tap Send)
          </button>

          <button
            onClick={handleCopyLink}
            className="btn-civic"
            style={{
              width: '100%',
              padding: '10px',
              backgroundColor: 'var(--surface-elevated)',
              color: 'var(--text-primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              borderRadius: '8px'
            }}
          >
            {copied ? <Check size={16} color="var(--safe-emerald)" /> : <Copy size={16} />}
            <span>{copied ? 'Live Link Copied!' : 'Copy Live Tracking Link'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
