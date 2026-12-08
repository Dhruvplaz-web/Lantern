import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnline } from '../../services/offline';
import { useSafetyText } from '../../i18n/safetyText';

/** Shown while the phone has no internet: says what still works. */
export const OfflineBanner: React.FC = () => {
  const online = useOnline();
  const t = useSafetyText();
  if (online) return null;
  return (
    <div role="status" data-testid="offline-banner" style={{
      display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 12px', fontSize: '12px', fontWeight: 700,
      backgroundColor: 'rgba(245,158,11,0.15)', borderBottom: '1px solid rgba(245,158,11,0.4)', color: '#fde68a',
    }}>
      <WifiOff size={14} />
      <span>{t.offline}</span>
    </div>
  );
};

export default OfflineBanner;
