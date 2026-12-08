import React from 'react';
import type { AppLanguage } from '../../types/routing';

interface Props {
  /** null = leaving now */
  value: Date | null;
  onChange: (next: Date | null) => void;
  currentLanguage?: AppLanguage;
}

const TEXT = {
  en: { leaving: 'Leaving', now: 'Now', at: 'At', scored: (h: string, dark: boolean) => `Routes are scored for ${h}${dark ? ' (after dark)' : ''}.`, tomorrow: 'tomorrow' },
  hi: { leaving: 'निकलना', now: 'अभी', at: 'समय', scored: (h: string, dark: boolean) => `रास्ते ${h}${dark ? ' (अंधेरे के बाद)' : ''} के हिसाब से आंके गए हैं।`, tomorrow: 'कल' },
  mr: { leaving: 'निघणे', now: 'आता', at: 'वेळ', scored: (h: string, dark: boolean) => `मार्ग ${h}${dark ? ' (अंधार पडल्यानंतर)' : ''} नुसार मोजले आहेत.`, tomorrow: 'उद्या' },
};

const QUICK_HOURS = [21, 22, 23];

function istParts(d: Date) {
  const ist = new Date(d.getTime() + 5.5 * 3600000);
  return { h: ist.getUTCHours(), m: ist.getUTCMinutes() };
}

/** Next time (today or tomorrow, India time) that the clock shows h:m. */
export function nextIstTime(h: number, m: number, from: Date = new Date()): Date {
  const ist = new Date(from.getTime() + 5.5 * 3600000);
  const target = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), h, m) - 5.5 * 3600000;
  return new Date(target <= from.getTime() - 60000 ? target + 86400000 : target);
}

function label(d: Date) {
  const { h, m } = istParts(d);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}`;
}

function isDark(d: Date) {
  const { h } = istParts(d);
  return h >= 19 || h < 6;
}

export const DepartureTimePicker: React.FC<Props> = ({ value, onChange, currentLanguage = 'en' }) => {
  const t = TEXT[currentLanguage as keyof typeof TEXT] ?? TEXT.en;
  const shown = value ?? new Date();
  const istDay = (d: Date) => new Date(d.getTime() + 5.5 * 3600000).getUTCDate();
  const isTomorrow = value !== null && istDay(value) !== istDay(new Date());
  const chip = (active: boolean): React.CSSProperties => ({
    padding: '4px 9px',
    borderRadius: '999px',
    border: `1px solid ${active ? 'var(--accent-amber, #f59e0b)' : 'rgba(255,255,255,0.15)'}`,
    backgroundColor: active ? 'rgba(245,158,11,0.18)' : 'transparent',
    color: active ? '#fde68a' : 'var(--text-secondary, #cbd5e1)',
    fontSize: '11px',
    fontWeight: 700,
    cursor: 'pointer',
  });
  const timeValue = value ? `${String(istParts(value).h).padStart(2, '0')}:${String(istParts(value).m).padStart(2, '0')}` : '';

  return (
    <div data-testid="departure-picker" style={{ marginTop: '8px' }}>
      <div role="group" aria-label={t.leaving} style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-secondary, #94a3b8)' }}>{t.leaving}:</span>
        <button type="button" style={chip(value === null)} aria-pressed={value === null} onClick={() => onChange(null)}>
          {t.now}
        </button>
        {QUICK_HOURS.map(h => {
          const d = nextIstTime(h, 0);
          const active = value !== null && istParts(value).h === h && istParts(value).m === 0;
          return (
            <button key={h} type="button" style={chip(active)} aria-pressed={active} onClick={() => onChange(d)}>
              {label(d)}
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
              if (Number.isFinite(hh) && Number.isFinite(mm)) onChange(nextIstTime(hh, mm));
              else onChange(null);
            }}
            style={{ background: 'transparent', color: 'inherit', border: '1px solid rgba(255,255,255,0.15)', borderRadius: '6px', padding: '2px 4px', fontSize: '11px' }}
          />
        </label>
      </div>
      <div style={{ fontSize: '10px', color: 'var(--text-secondary, #94a3b8)', marginTop: '4px' }}>
        {t.scored(`${label(shown)}${isTomorrow ? ` ${t.tomorrow}` : ''}`, isDark(shown))}
      </div>
    </div>
  );
};
