import React, { useEffect, useState } from 'react';
import { WifiOff, PhoneCall } from 'lucide-react';
import { useOnline } from '../../services/offline';
import { useSafetyText } from '../../i18n/safetyText';
import { getOfflineCorridor } from '../../services/offlineRoutingStore';

interface SavedRouteMeta {
  name: string;
  timestamp: number;
}

function readLocalSavedMeta(): SavedRouteMeta | null {
  try {
    const raw = localStorage.getItem('surakshit_offline_corridor_active');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.name === 'string' && typeof parsed.timestamp === 'number') {
      return { name: parsed.name, timestamp: parsed.timestamp };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

/** Shown while the phone has no internet: shows what works, last saved route/time, and 112 call button. */
export const OfflineBanner: React.FC = () => {
  const online = useOnline();
  const t = useSafetyText();
  const [savedMeta, setSavedMeta] = useState<SavedRouteMeta | null>(() => readLocalSavedMeta());

  useEffect(() => {
    if (online) return;
    setSavedMeta(readLocalSavedMeta());
    let active = true;
    getOfflineCorridor().then((stored) => {
      if (!active || !stored?.route) return;
      setSavedMeta({ name: stored.route.name, timestamp: stored.timestamp });
    }).catch(() => undefined);
    return () => { active = false; };
  }, [online]);

  if (online) return null;

  return (
    <div
      role="status"
      data-testid="offline-banner"
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '8px',
        padding: '8px 12px',
        fontSize: '12px',
        fontWeight: 700,
        backgroundColor: 'rgba(245,158,11,0.15)',
        borderBottom: '1px solid rgba(245,158,11,0.4)',
        color: '#fde68a',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: '1 1 240px' }}>
        <WifiOff size={14} style={{ flexShrink: 0 }} />
        <div style={{ minWidth: 0 }}>
          <div>{t.offline}</div>
          <div style={{ fontSize: '11px', fontWeight: 500, opacity: 0.92 }}>
            {savedMeta
              ? `Last saved route: ${savedMeta.name} (saved ${new Date(savedMeta.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`
              : 'No route saved offline yet.'}
          </div>
        </div>
      </div>
      <a
        href="tel:112"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
          padding: '6px 12px',
          borderRadius: '8px',
          backgroundColor: '#ef4444',
          color: '#ffffff',
          fontSize: '12px',
          fontWeight: 800,
          textDecoration: 'none',
          flexShrink: 0,
        }}
      >
        <PhoneCall size={13} />
        <span>Call 112</span>
      </a>
    </div>
  );
};

export default OfflineBanner;
