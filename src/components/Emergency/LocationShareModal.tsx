/**
 * Lantern - start live location sharing with a guardian (explicit consent).
 *
 * Step 1: choose who (saved guardians or "anyone I send the link to"), the name they will see,
 *         and how long to share. Nothing is sent before "Start sharing".
 * Step 2: the live link is ready; send it via WhatsApp / SMS / copy. Stop any time.
 */
import React, { Suspense, useState } from 'react';
import { MapPin, ShieldCheck, X, AlertCircle, Loader2, CheckCircle, Copy, Check, MessageCircle, Send, StopCircle } from 'lucide-react';
import { locationShareService, LocationShareSession } from '../../services/locationShareService';
import { buildSmsHref } from '../../utils/sms';
import { useAuth } from '../../context/AuthContext';
import { useSafetyText } from '../../i18n/safetyText';
import { FEATURES } from '../../config/features';
import { ErrorBoundary } from '../Common/ErrorBoundary';

const ShareQrCode = React.lazy(() => import('./ShareQrCode'));

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSharingStarted?: (session: LocationShareSession) => void;
  /** Minutes to suggest for "reach by" (e.g. the route's travel time + 10). */
  suggestedReachByMinutes?: number;
}

const DURATIONS = [
  { minutes: 30, label: '30 min' },
  { minutes: 60, label: '1 hour' },
  { minutes: 120, label: '2 hours' },
  { minutes: 240, label: '4 hours' }
];

function digitsOnly(phone: string): string {
  return phone.replace(/[^0-9+]/g, '');
}

export const LocationShareModal: React.FC<Props> = ({ isOpen, onClose, onSharingStarted, suggestedReachByMinutes }) => {
  const { user } = useAuth();
  const guardians = user?.trustedGuardians || [];

  const [selected, setSelected] = useState<{ name: string; phone: string }>(
    guardians.length > 0 ? { name: guardians[0].name, phone: guardians[0].phone } : { name: 'My guardian', phone: '' }
  );
  const [displayName, setDisplayName] = useState(user?.displayName?.split(' ')[0] || '');
  const [duration, setDuration] = useState(120);
  const t = useSafetyText();
  const [reachBy, setReachBy] = useState<number | null>(suggestedReachByMinutes ?? null);
  React.useEffect(() => {
    if (isOpen && !locationShareService.getSession().isActive) setReachBy(suggestedReachByMinutes ?? null);
  }, [isOpen, suggestedReachByMinutes]);
  const reachOptions = Array.from(new Set([...(suggestedReachByMinutes ? [suggestedReachByMinutes] : []), 15, 30, 60])).sort((a, b) => a - b);
  const [isStarting, setIsStarting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [session, setSession] = useState<LocationShareSession>(locationShareService.getSession());
  const [copied, setCopied] = useState(false);
  const [copiedMsg, setCopiedMsg] = useState(false);

  React.useEffect(() => locationShareService.subscribe(setSession), []);

  if (!isOpen) return null;

  const handleStart = async () => {
    setIsStarting(true);
    setErrorMessage(null);
    try {
      const s = await locationShareService.startSharing(selected.name, selected.phone, {
        durationMinutes: duration,
        displayName: displayName.trim() || 'Surakshit Path user',
        expectedInMinutes: reachBy
      });
      onSharingStarted?.(s);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Could not start sharing.');
    } finally {
      setIsStarting(false);
    }
  };

  const at = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const message = session.expectedBy
    ? t.msgWithTimer(at(session.expectedBy), session.shareUrl)
    : t.msgNoTimer(session.expiresAt ? at(session.expiresAt) : '…', session.shareUrl);
  const phone = digitsOnly(selected.phone);
  const waNumber = phone.replace(/^\+/, '');
  const whatsappHref = waNumber
    ? `https://wa.me/${waNumber}?text=${encodeURIComponent(message)}`
    : `https://wa.me/?text=${encodeURIComponent(message)}`;
  const smsHref = buildSmsHref(phone ? [phone] : [], message);

  const copyLink = () => {
    navigator.clipboard?.writeText(session.shareUrl).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }).catch(() => setErrorMessage('Could not copy automatically. Long-press the link to copy it.'));
  };

  const copyMessage = () => {
    navigator.clipboard?.writeText(message).then(() => {
      setCopiedMsg(true);
      setTimeout(() => setCopiedMsg(false), 2500);
    }).catch(() => setErrorMessage('Could not copy message automatically. Use Copy link above.'));
  };

  const pill = (active: boolean): React.CSSProperties => ({
    padding: '8px 10px', borderRadius: '10px', fontSize: '12px', fontWeight: 700, cursor: 'pointer',
    border: `1.5px solid ${active ? 'var(--haven-blue)' : 'var(--border-subtle)'}`,
    backgroundColor: active ? 'rgba(59,130,246,0.15)' : 'var(--surface-elevated)', color: 'var(--text-primary)'
  });

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="live-share-title"
      style={{ zIndex: 5000, backgroundColor: 'rgba(5, 7, 12, 0.85)', backdropFilter: 'blur(12px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="modal-dialog" style={{ width: '100%', maxWidth: '460px', maxHeight: '92vh', overflowY: 'auto', backgroundColor: 'var(--surface-card)', borderRadius: '20px', border: '1.5px solid var(--border-medium)', padding: '22px', color: 'var(--text-primary)' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: '14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <MapPin size={22} color="var(--haven-blue)" />
            <div>
              <h2 id="live-share-title" style={{ fontSize: '17px', fontWeight: 800, margin: 0 }}>
                {session.isActive ? 'Live location is being shared' : 'Share live location?'}
              </h2>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>A guardian can follow you in any browser, no app needed</div>
            </div>
          </div>
          <button onClick={onClose} className="btn-civic" aria-label="Close" style={{ padding: '6px' }}><X size={18} /></button>
        </div>

        {!session.isActive ? (
          <>
            <div
              data-testid="web-tracking-limitations-notice"
              role="note"
              style={{
                fontSize: '12px',
                lineHeight: 1.5,
                color: '#fde68a',
                backgroundColor: 'rgba(245, 158, 11, 0.12)',
                border: '1px solid rgba(245, 158, 11, 0.38)',
                borderRadius: '10px',
                padding: '10px 12px',
                marginBottom: '10px',
              }}
            >
              <strong>Web browser limits (read before starting):</strong> Live tracking stops when your phone locks, your screen is off, or you switch apps/tabs. This website does NOT monitor you when closed or when your phone screen is off, and alerts nobody automatically. WhatsApp and SMS alerts are NOT sent automatically — you must tap <strong>Send</strong> yourself inside WhatsApp or SMS.
            </div>
            <div style={{ fontSize: '12px', lineHeight: 1.5, color: 'var(--text-secondary)', backgroundColor: 'var(--surface-elevated)', borderRadius: '12px', padding: '12px', marginBottom: '14px' }}>
              Anyone with the link can see your position until you stop or the time runs out. Your phone sends a position about every 10 seconds only while Surakshit Path stays open on screen. The server keeps only your latest position and a short trail, and deletes them when sharing ends.
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--safe-emerald)', fontWeight: 700, fontSize: '11px', marginTop: '8px' }}>
                <ShieldCheck size={14} /> Secret link · stop any time · ends automatically
              </div>
            </div>

            <div style={{ marginBottom: '14px' }}>
              <div style={{ fontSize: '11px', fontWeight: 800, textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '6px' }}>Send to</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {guardians.map(g => (
                  <button key={g.id} type="button" style={{ ...pill(selected.name === g.name), display: 'flex', justifyContent: 'space-between', alignItems: 'center', textAlign: 'left' }}
                    onClick={() => setSelected({ name: g.name, phone: g.phone })} aria-pressed={selected.name === g.name}>
                    <span>{g.name} ({g.relationship}) <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>{g.phone}</span></span>
                    {selected.name === g.name && <CheckCircle size={16} color="var(--haven-blue)" />}
                  </button>
                ))}
                <button type="button" style={pill(!guardians.some(g => g.name === selected.name))} aria-pressed={!guardians.some(g => g.name === selected.name)}
                  onClick={() => setSelected({ name: 'My guardian', phone: '' })}>
                  Someone else (I&apos;ll send the link myself)
                </button>
              </div>
            </div>

            <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '14px' }}>
              Name your guardian will see
              <input value={displayName} maxLength={40} onChange={e => setDisplayName(e.target.value)} placeholder="e.g. Priya"
                style={{ display: 'block', width: '100%', marginTop: '6px', padding: '9px', borderRadius: '8px', border: '1px solid var(--border-subtle)', backgroundColor: 'var(--surface-elevated)', color: 'var(--text-primary)', boxSizing: 'border-box', textTransform: 'none', fontWeight: 400 }} />
            </label>

            <div style={{ marginBottom: '16px' }}>
              <div style={{ fontSize: '11px', fontWeight: 800, textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '6px' }}>Share for</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px' }}>
                {DURATIONS.map(d => (
                  <button key={d.minutes} type="button" style={pill(duration === d.minutes)} aria-pressed={duration === d.minutes} onClick={() => setDuration(d.minutes)}>{d.label}</button>
                ))}
              </div>
            </div>

            <div style={{ marginBottom: '16px' }} data-testid="reach-by-options">
              <div style={{ fontSize: '11px', fontWeight: 800, textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '6px' }}>{t.timerTitle}</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                <button type="button" style={pill(reachBy === null)} aria-pressed={reachBy === null} onClick={() => setReachBy(null)}>{t.noTimer}</button>
                {reachOptions.map(m => (
                  <button key={m} type="button" style={pill(reachBy === m)} aria-pressed={reachBy === m} onClick={() => setReachBy(m)}>
                    {t.reachIn(m, m === suggestedReachByMinutes)}
                  </button>
                ))}
              </div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '6px', lineHeight: 1.4 }}>
                {reachBy ? t.timerOnHelp : t.timerOffHelp}
              </div>
            </div>

            {errorMessage && (
              <div role="alert" style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', padding: '10px', borderRadius: '10px', backgroundColor: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.4)', color: '#fecaca', fontSize: '12px', marginBottom: '12px' }}>
                <AlertCircle size={16} style={{ flexShrink: 0 }} /> <span>{errorMessage}</span>
              </div>
            )}

            <div style={{ display: 'flex', gap: '10px' }}>
              <button type="button" onClick={onClose} className="btn-civic" style={{ flex: 1, padding: '12px' }}>Cancel</button>
              <button type="button" onClick={handleStart} disabled={isStarting} className="btn-civic btn-primary-amber" style={{ flex: 2, padding: '12px', fontWeight: 800 }}>
                {isStarting ? <><Loader2 size={15} className="spin" /> Starting…</> : <>Start sharing</>}
              </button>
            </div>
          </>
        ) : (
          <>
            <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '10px' }}>
              Send this link to {session.trustedContactName || 'your guardian'}. It works until{' '}
              <strong>{at(session.expiresAt)}</strong>.
              {session.expectedBy > 0 && <> {t.reachByThenTap(at(session.expectedBy))}</>}
            </div>
            <div data-testid="live-share-link" style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', wordBreak: 'break-all', padding: '10px', borderRadius: '8px', backgroundColor: 'var(--surface-elevated)', border: '1px solid var(--border-subtle)', marginBottom: '10px', userSelect: 'all' }}>
              {session.shareUrl}
            </div>
            {FEATURES.guardianQr && (
              <ErrorBoundary fallback={null}>
                <Suspense fallback={null}>
                  <ShareQrCode value={session.shareUrl} />
                </Suspense>
              </ErrorBoundary>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '12px' }}>
              <a href={whatsappHref} target="_blank" rel="noopener noreferrer" className="btn-civic" style={{ padding: '10px', justifyContent: 'center', textDecoration: 'none' }}>
                <MessageCircle size={14} /> WhatsApp (tap Send)
              </a>
              <a href={smsHref} data-testid="live-share-sms-link" className="btn-civic" style={{ padding: '10px', justifyContent: 'center', textDecoration: 'none' }}>
                <Send size={14} /> SMS (tap Send)
              </a>
              <button type="button" onClick={copyLink} className="btn-civic" style={{ padding: '10px', justifyContent: 'center' }}>
                {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Link copied' : 'Copy link'}
              </button>
              <button type="button" onClick={copyMessage} className="btn-civic" style={{ padding: '10px', justifyContent: 'center' }}>
                {copiedMsg ? <Check size={14} /> : <Copy size={14} />} {copiedMsg ? 'Text copied' : 'Copy message'}
              </button>
            </div>
            <div style={{ fontSize: '11px', color: session.sendStatus === 'retrying' ? '#fde68a' : 'var(--text-muted)', marginBottom: '12px' }}>
              {session.lastSentAt
                ? `Last position sent ${Math.max(0, Math.round((Date.now() - session.lastSentAt) / 1000))} seconds ago${session.sendStatus === 'retrying' ? ' · connection problem, retrying' : ''}.`
                : 'Sending your first position…'}
              {' '}Tracking stops if your phone locks or you switch apps; press Send in WhatsApp/SMS yourself.
            </div>
            <button type="button" onClick={() => { void locationShareService.confirmArrived(); }} className="btn-civic" style={{ width: '100%', padding: '12px', justifyContent: 'center', fontWeight: 800, marginBottom: '8px', backgroundColor: 'rgba(16,185,129,0.2)', color: '#6ee7b7' }}>
              <CheckCircle size={15} /> {t.arrivedSafely}
            </button>
            <button type="button" onClick={() => locationShareService.stopSharing()} className="btn-civic btn-danger-crimson" style={{ width: '100%', padding: '12px', justifyContent: 'center', fontWeight: 800 }}>
              <StopCircle size={15} /> Stop sharing now
            </button>
          </>
        )}
      </div>
    </div>
  );
};

export default LocationShareModal;
