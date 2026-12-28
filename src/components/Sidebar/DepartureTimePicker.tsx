import React, { useEffect, useState } from 'react';
import type { AppLanguage } from '../../types/routing';

interface Props {
  /** null = leaving now (synced to user's live device clock) */
  value: Date | null;
  onChange: (next: Date | null) => void;
  currentLanguage?: AppLanguage;
  /** Optional parent-supplied live clock so route scoring and UI share the exact same tick */
  now?: Date;
}

const TEXT = {
  en: {
    leaving: 'Leaving',
    now: 'Now',
    at: 'At',
    live: 'Synced with your clock',
    scored: (h: string, dark: boolean) => `Routes are scored for ${h}${dark ? ' (after dark)' : ''}.`,
    tomorrow: 'tomorrow',
  },
  hi: {
    leaving: 'निकलना',
    now: 'अभी',
    at: 'समय',
    live: 'आपकी घड़ी से सिंक',
    scored: (h: string, dark: boolean) => `रास्ते ${h}${dark ? ' (अंधेरे के बाद)' : ''} के हिसाब से आंके गए हैं।`,
    tomorrow: 'कल',
  },
  mr: {
    leaving: 'निघणे',
    now: 'आता',
    at: 'वेळ',
    live: 'तुमच्या घड्याळाशी सिंक',
    scored: (h: string, dark: boolean) => `मार्ग ${h}${dark ? ' (अंधार पडल्यानंतर)' : ''} नुसार मोजले आहेत.`,
    tomorrow: 'उद्या',
  },
};

const QUICK_HOURS = [21, 22, 23];

function istParts(d: Date) {
  const ist = new Date(d.getTime() + 5.5 * 3600000);
  return { h: ist.getUTCHours(), m: ist.getUTCMinutes() };
}

function localParts(d: Date) {
  return { h: d.getHours(), m: d.getMinutes() };
}

/** Next time (today or tomorrow, India time) that the clock shows h:m. */
export function nextIstTime(h: number, m: number, from: Date = new Date()): Date {
  const ist = new Date(from.getTime() + 5.5 * 3600000);
  const target = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), h, m) - 5.5 * 3600000;
  return new Date(target <= from.getTime() - 60000 ? target + 86400000 : target);
}

/** Next time (today or tomorrow, user's local device clock) that the clock shows h:m. */
export function nextLocalTime(h: number, m: number, from: Date = new Date()): Date {
  const target = new Date(from.getFullYear(), from.getMonth(), from.getDate(), h, m, 0, 0);
  if (target.getTime() <= from.getTime() - 60000) {
    target.setDate(target.getDate() + 1);
  }
  return target;
}

function formatClock(d: Date) {
  const { h, m } = localParts(d);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}

function labelShort(h: number, m: number) {
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}`;
}

function isDark(d: Date) {
  const { h } = localParts(d);
  return h >= 19 || h < 6;
}

function isSameLocalDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export const DepartureTimePicker: React.FC<Props> = ({ value, onChange, currentLanguage = 'en', now }) => {
  const t = TEXT[currentLanguage as keyof typeof TEXT] ?? TEXT.en;
  const [internalNow, setInternalNow] = useState<Date>(() => now ?? new Date());

  // Keep internal clock synced to exact minute boundaries + tab focus/visibility when no parent clock is passed.
  useEffect(() => {
    if (now) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const syncAndSchedule = () => {
      const current = new Date();
      setInternalNow(current);
      const delay = Math.max(250, 60000 - (current.getTime() % 60000) + 50);
      timer = setTimeout(syncAndSchedule, delay);
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (timer) clearTimeout(timer);
        syncAndSchedule();
      }
    };
    const handleFocus = () => {
      if (timer) clearTimeout(timer);
      syncAndSchedule();
    };
    syncAndSchedule();
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
    };
  }, [now]);

  const currentNow = now ?? internalNow;
  const shown = value ?? currentNow;
  const isTomorrow = value !== null && !isSameLocalDay(value, currentNow);
  const chip = (active: boolean): React.CSSProperties => ({
    minHeight: '28px',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '4px 10px',
    borderRadius: '999px',
    border: `1px solid ${active ? 'var(--accent-amber, #f59e0b)' : 'rgba(255,255,255,0.15)'}`,
    backgroundColor: active ? 'rgba(245,158,11,0.18)' : 'transparent',
    color: active ? '#fde68a' : 'var(--text-secondary, #cbd5e1)',
    fontSize: '11px',
    fontWeight: 700,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  });
  const timeValue = value
    ? `${String(localParts(value).h).padStart(2, '0')}:${String(localParts(value).m).padStart(2, '0')}`
    : `${String(localParts(currentNow).h).padStart(2, '0')}:${String(localParts(currentNow).m).padStart(2, '0')}`;
  const displayTime = value === null ? formatClock(currentNow) : labelShort(localParts(shown).h, localParts(shown).m);

  return (
    <div data-testid="departure-picker" style={{ marginTop: '8px' }}>
      <div role="group" aria-label={t.leaving} style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-secondary, #94a3b8)' }}>{t.leaving}:</span>
        <button
          type="button"
          data-testid="departure-now-btn"
          style={chip(value === null)}
          aria-pressed={value === null}
          onClick={() => onChange(null)}
        >
          {value === null ? `${t.now} · ${formatClock(currentNow)}` : t.now}
        </button>
        {QUICK_HOURS.map(h => {
          const d = nextLocalTime(h, 0, currentNow);
          const active = value !== null && localParts(value).h === h && localParts(value).m === 0;
          return (
            <button key={h} type="button" style={chip(active)} aria-pressed={active} onClick={() => onChange(d)}>
              {labelShort(h, 0)}
            </button>
          );
        })}
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: 'var(--text-secondary, #94a3b8)' }}>
          {t.at}
          <input
            type="time"
            aria-label={`${t.leaving} ${t.at}`}
            value={timeValue}
            onChange={e => {
              const [hh, mm] = e.target.value.split(':').map(Number);
              if (Number.isFinite(hh) && Number.isFinite(mm)) onChange(nextLocalTime(hh, mm, currentNow));
              else onChange(null);
            }}
            style={{ background: 'transparent', color: 'inherit', border: '1px solid rgba(255,255,255,0.15)', borderRadius: '6px', padding: '2px 4px', fontSize: '11px' }}
          />
        </label>
      </div>
      <div
        data-testid="departure-clock-status"
        style={{ fontSize: '10px', color: 'var(--text-secondary, #94a3b8)', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}
      >
        <span>{t.scored(`${displayTime}${isTomorrow ? ` ${t.tomorrow}` : ''}`, isDark(shown))}</span>
        {value === null && (
          <span style={{ color: 'var(--safe-emerald, #10b981)', fontWeight: 600 }}>· {t.live}</span>
        )}
      </div>
    </div>
  );
};

// Keep istParts referenced cleanly for callers expecting IST helpers in this module
export { istParts };
