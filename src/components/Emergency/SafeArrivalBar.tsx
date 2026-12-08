/**
 * Shown while live location is shared:
 *  - a small bar with "reach by" time, "I've arrived" and "+15 min";
 *  - when the reach-by time passes, a full-screen "Are you safe?" prompt (the guardian page
 *    already shows the trip as late), with arrive / more time / SOS.
 *  - a note when the battery is low (updates slow down to save power).
 */
import React, { useEffect, useState } from 'react';
import { CheckCircle, Clock, BatteryLow, AlertTriangle, Loader2 } from 'lucide-react';
import { locationShareService, LocationShareSession } from '../../services/locationShareService';
import { useSafetyText } from '../../i18n/safetyText';

interface Props {
  onSos: () => void;
  /** Called after arrival is confirmed (e.g. to ask how the trip felt). */
  onArrived?: () => void;
}

function who(name: string, fallback: string) {
  return !name || /^(my )?guardian$/i.test(name.trim()) ? fallback : name;
}

function hhmm(ms: number) {
  return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export const SafeArrivalBar: React.FC<Props> = ({ onSos, onArrived }) => {
  const [s, setS] = useState<LocationShareSession>(locationShareService.getSession());
  const [busy, setBusy] = useState<'arrive' | 'extend' | null>(null);
  const [justArrived, setJustArrived] = useState(false);
  const t = useSafetyText();
  useEffect(() => locationShareService.subscribe(setS), []);
  useEffect(() => {
    if (!justArrived) return;
    const t = setTimeout(() => setJustArrived(false), 6000);
    return () => clearTimeout(t);
  }, [justArrived]);

  const arrive = async () => {
    setBusy('arrive');
    const ok = await locationShareService.confirmArrived();
    setBusy(null);
    if (ok) {
      setJustArrived(true);
      onArrived?.();
    }
  };
  const extend = async () => {
    setBusy('extend');
    await locationShareService.extendCheckIn(15);
    setBusy(null);
  };

  if (justArrived) {
    return (
      <div role="status" data-testid="arrived-toast" style={bar('rgba(16,185,129,0.95)')}>
        <CheckCircle size={16} /> {t.arrivedToast}
      </div>
    );
  }
  if (!s.isActive) return null;

  if (s.checkInDue) {
    return (
      <div role="alertdialog" aria-modal="true" aria-labelledby="checkin-title" data-testid="checkin-prompt"
        style={{ position: 'fixed', inset: 0, zIndex: 6000, backgroundColor: 'rgba(5,7,12,0.92)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
        <div style={{ maxWidth: '420px', width: '100%', backgroundColor: 'var(--surface-card)', border: '2px solid var(--accent-amber, #f59e0b)', borderRadius: '20px', padding: '22px', color: 'var(--text-primary)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
            <AlertTriangle size={26} color="#f59e0b" />
            <h2 id="checkin-title" style={{ margin: 0, fontSize: '20px', fontWeight: 800 }}>{t.areYouSafe}</h2>
          </div>
          <p style={{ fontSize: '13px', lineHeight: 1.5, color: 'var(--text-secondary)', margin: '0 0 16px' }}>
            {t.plannedBy(hhmm(s.expectedBy), who(s.trustedContactName, t.yourGuardian))}
          </p>
          {s.error && <div role="alert" style={{ fontSize: '12px', color: '#fecaca', marginBottom: '10px' }}>{s.error}</div>}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <button type="button" onClick={arrive} disabled={busy !== null} className="btn-civic" style={{ ...big, backgroundColor: 'var(--safe-emerald, #10b981)', color: '#04120c' }}>
              {busy === 'arrive' ? <Loader2 size={16} className="spin" /> : <CheckCircle size={16} />} {t.arrivedSafely}
            </button>
            <button type="button" onClick={extend} disabled={busy !== null} className="btn-civic" style={big}>
              {busy === 'extend' ? <Loader2 size={16} className="spin" /> : <Clock size={16} />} {t.more15}
            </button>
            <button type="button" onClick={onSos} className="btn-civic btn-danger-crimson" style={big}>
              <AlertTriangle size={16} /> {t.needHelp}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const late = s.expectedBy > 0 && Date.now() > s.expectedBy;
  return (
    <div data-testid="safe-arrival-bar" style={bar('rgba(15,23,42,0.95)')}>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
        <span aria-hidden style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#10b981', flexShrink: 0 }} />
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {s.expectedBy ? t.liveBy(hhmm(s.expectedBy)) : t.sharingLive}{late ? t.late : ''}
        </span>
        {s.lowBattery && (
          <span title={t.batteryLowTitle} style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', color: '#fde68a' }}>
            <BatteryLow size={14} /> {s.batteryLevel}%
          </span>
        )}
      </span>
      <span style={{ display: 'inline-flex', gap: '6px', flexShrink: 0 }}>
        {s.expectedBy > 0 && (
          <button type="button" onClick={extend} disabled={busy !== null} className="btn-civic" style={small}>{t.plus15}</button>
        )}
        <button type="button" onClick={arrive} disabled={busy !== null} className="btn-civic" style={{ ...small, backgroundColor: 'rgba(16,185,129,0.2)', color: '#6ee7b7' }}>
          {busy === 'arrive' ? <Loader2 size={13} className="spin" /> : <CheckCircle size={13} />} {t.arrivedShort}
        </button>
      </span>
    </div>
  );
};

const big: React.CSSProperties = { width: '100%', padding: '14px', justifyContent: 'center', fontSize: '15px', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '8px' };
const small: React.CSSProperties = { padding: '6px 10px', fontSize: '12px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '4px' };
function bar(bg: string): React.CSSProperties {
  return {
    position: 'fixed', left: '50%', transform: 'translateX(-50%)', bottom: '76px', zIndex: 4500, width: 'min(560px, calc(100vw - 24px))',
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '8px 10px', borderRadius: '14px',
    backgroundColor: bg, border: '1px solid rgba(255,255,255,0.12)', color: '#f8fafc', fontSize: '12px', fontWeight: 700,
    boxShadow: '0 8px 24px rgba(0,0,0,0.4)', boxSizing: 'border-box',
  };
}

export default SafeArrivalBar;
