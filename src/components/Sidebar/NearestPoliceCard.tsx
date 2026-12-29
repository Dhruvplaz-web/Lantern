import React, { useMemo, useState } from 'react';
import { useLiveShelters, isValidRealHospital } from '../../services/liveShelterService';
import { SafeHaven, AppLanguage } from '../../types/routing';
import { getTranslation } from '../../services/localizationService';
import { initiateDirectCall, sanitizePhoneNumber } from '../../services/directActionService';
import { buildSmsHref, policeMessage } from '../../utils/sms';
import { recordSosEvent } from '../../services/sosLogService';
import { Shield, Phone, Navigation, AlertOctagon, HeartPulse, Check, ChevronDown, ChevronUp, MessageSquare } from 'lucide-react';

interface Props {
  currentCoordinates: [number, number] | null;
  onRerouteToPolice: (station: SafeHaven) => void;
  currentLanguage?: AppLanguage;
}

interface RankedHaven {
  haven: SafeHaven;
  distanceMeters: number;
}

function distMetersBetween(a: [number, number], b: [number, number]): number {
  const dLat = (b[0] - a[0]) * 111000;
  const dLng = (b[1] - a[1]) * 105000;
  return Math.round(Math.sqrt(dLat * dLat + dLng * dLng));
}

function formatDist(m: number): string {
  return m < 1000 ? `${m}m` : `${(m / 1000).toFixed(1)}km`;
}

function rankByType(
  havens: SafeHaven[],
  coords: [number, number] | null,
  type: 'police' | 'hospital',
  limit: number = 5
): RankedHaven[] {
  if (!coords) return [];
  const seen = new Set<string>();
  const out: RankedHaven[] = [];
  for (const h of havens) {
    if (h.type !== type || !h.coordinates) continue;
    if (type === 'hospital' && !isValidRealHospital(h)) continue;
    const key = `${h.name.toLowerCase().trim()}|${h.coordinates[0].toFixed(3)},${h.coordinates[1].toFixed(3)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const distanceMeters = distMetersBetween(coords, h.coordinates);
    if (distanceMeters > 25000) continue;
    out.push({ haven: h, distanceMeters });
  }
  out.sort((a, b) => {
    // Rank OSM emergency=yes hospitals first, then nearest distance
    if (type === 'hospital') {
      const aEm = a.haven.isEmergency ? 1 : 0;
      const bEm = b.haven.isEmergency ? 1 : 0;
      if (aEm !== bEm) return bEm - aEm;
    }
    return a.distanceMeters - b.distanceMeters;
  });
  return out.slice(0, limit);
}

export const NearestPoliceCard: React.FC<Props> = ({
  currentCoordinates,
  onRerouteToPolice,
  currentLanguage = 'en',
}) => {
  const t = getTranslation(currentLanguage);
  const { havens: liveHavens } = useLiveShelters(currentCoordinates);
  const [showMore, setShowMore] = useState(false);
  const [callFeedback, setCallFeedback] = useState<string | null>(null);

  const topPolice = useMemo(
    () => rankByType(liveHavens, currentCoordinates, 'police', 5),
    [liveHavens, currentCoordinates?.[0], currentCoordinates?.[1]]
  );
  const topHospitals = useMemo(
    () => rankByType(liveHavens, currentCoordinates, 'hospital', 5),
    [liveHavens, currentCoordinates?.[0], currentCoordinates?.[1]]
  );

  const primary = topPolice[0] ?? null;

  const handleCall = async (e: React.MouseEvent, phone: string, name: string) => {
    e.preventDefault();
    initiateDirectCall(phone, name);
    let copied = false;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(phone);
        copied = true;
      }
    } catch {
      copied = false;
    }
    setCallFeedback(copied ? `Dialer opened for ${name}. Number copied.` : `Dialer opened for ${name} (${phone}).`);
    setTimeout(() => setCallFeedback(null), 3000);
  };

  if (!primary) {
    return (
      <div
        style={{
          backgroundColor: 'rgba(239, 68, 68, 0.10)',
          border: '1px solid rgba(239, 68, 68, 0.35)',
          borderRadius: 'var(--radius-lg)',
          padding: '12px 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
        }}
      >
        <div style={{ fontSize: '12px', fontWeight: 700, color: '#fecaca' }}>
          {currentCoordinates
            ? 'No mapped police stations nearby yet. Emergency: 112'
            : 'Set a starting point to locate nearby police & hospitals. Emergency: 112'}
        </div>
        <button
          type="button"
          onClick={(e) => handleCall(e, '112', 'Emergency 112')}
          className="btn-civic"
          style={{
            padding: '6px 12px',
            borderRadius: '8px',
            backgroundColor: 'rgba(239, 68, 68, 0.25)',
            border: '1px solid rgba(239, 68, 68, 0.5)',
            color: '#fff',
            fontSize: '11px',
            fontWeight: 800,
            cursor: 'pointer',
            flexShrink: 0,
          }}
        >
          Call 112
        </button>
      </div>
    );
  }

  const station = primary.haven;
  const distanceMeters = primary.distanceMeters;
  const hasRealStationPhone = Boolean(station.contact && !station.isPhoneFallback);
  const cleanStationPhone = sanitizePhoneNumber(hasRealStationPhone ? station.contact! : '112');
  const policeDraft = policeMessage({
    stationName: station.name,
    position: currentCoordinates,
  });
  const policeSmsHref = buildSmsHref(hasRealStationPhone ? [cleanStationPhone] : ['112'], policeDraft);
  const isSparseOrFar = distanceMeters > 3000;
  const walkingEtaMinutes = Math.max(1, Math.ceil(distanceMeters / 75));
  const extraPolice = topPolice.slice(1);
  const hasExtras = extraPolice.length > 0 || topHospitals.length > 0;

  const policeSubtitle =
    currentLanguage === 'mr'
      ? 'जवळचे पोलीस ठाणे · आपत्कालीन 112'
      : currentLanguage === 'hi'
      ? 'निकटतम पुलिस थाना · आपातकालीन 112'
      : 'Mapped Police Station · ERSS 112';

  const callStationLabel = hasRealStationPhone
    ? (currentLanguage === 'mr' ? 'कॉल करा' : currentLanguage === 'hi' ? 'कॉल करें' : 'Call')
    : 'Call 112 (Emergency)';
  const rerouteLabel =
    currentLanguage === 'mr' ? 'मार्ग वळवा' : currentLanguage === 'hi' ? 'मार्ग बदलें' : 'Reroute';

  const renderCompactRow = (item: RankedHaven, icon: 'police' | 'hospital') => {
    const h = item.haven;
    const hasPhone = Boolean(h.contact && !h.isPhoneFallback);
    const phone = sanitizePhoneNumber(hasPhone ? h.contact! : '112');
    const sourceBadge = h.confirmationStatus === 'unconfirmed'
      ? 'Unconfirmed'
      : h.source === 'overpass'
        ? 'OSM'
        : h.source === 'places_db'
          ? 'Places DB'
          : h.source === 'mappls'
            ? 'Mappls'
            : h.sourceLabel
              ? 'Sourced'
              : 'Local';
    return (
      <div
        key={h.id}
        data-testid={`nearby-${icon}-row`}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          padding: '7px 8px',
          borderRadius: '8px',
          backgroundColor: 'rgba(15, 23, 42, 0.5)',
          border: '1px solid rgba(255, 255, 255, 0.08)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0, flex: 1 }}>
          {icon === 'police' ? (
            <Shield size={13} color="#60a5fa" style={{ flexShrink: 0 }} aria-hidden="true" />
          ) : (
            <HeartPulse size={13} color="#f87171" style={{ flexShrink: 0 }} aria-hidden="true" />
          )}
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '11px', fontWeight: 700, color: '#f8fafc', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {h.name}
            </div>
            <div style={{ fontSize: '9.5px', color: 'var(--text-muted)' }}>
              {formatDist(item.distanceMeters)} · {h.hoursConfidence === 'verified_24_7' ? '24/7 (OSM)' : 'Hours unknown'} · {sourceBadge}
              {!hasPhone ? ' · Emergency line: 112' : ''}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: '4px', flexShrink: 0 }}>
          <a
            href={`tel:${phone}`}
            onClick={(e) => handleCall(e, phone, hasPhone ? h.name : `${h.name} (Emergency line 112)`)}
            aria-label={hasPhone ? `Call ${h.name}` : `Call emergency line 112 (no number listed for ${h.name})`}
            title={hasPhone ? `Call ${phone}` : 'Emergency line 112 (station number not listed)'}
            className="btn-civic"
            style={{ padding: '4px 6px', fontSize: '10px', textDecoration: 'none', color: icon === 'police' ? '#60a5fa' : '#fca5a5' }}
          >
            <Phone size={11} aria-hidden="true" />
          </a>
          <button
            type="button"
            onClick={() => onRerouteToPolice(h)}
            aria-label={`Reroute to ${h.name}`}
            className="btn-civic"
            style={{ padding: '4px 6px', fontSize: '10px', color: 'var(--accent-amber)' }}
          >
            <Navigation size={11} aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div
      data-testid="nearest-help-card"
      style={{
        backgroundColor: 'rgba(30, 58, 138, 0.14)',
        border: '1px solid rgba(59, 130, 246, 0.35)',
        borderRadius: 'var(--radius-lg)',
        padding: '12px 14px',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
      }}
    >
      {/* Primary nearest police station */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
          <div
            style={{
              width: '28px',
              height: '28px',
              borderRadius: '6px',
              backgroundColor: 'rgba(59, 130, 246, 0.25)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--haven-blue)',
              flexShrink: 0,
            }}
          >
            <Shield size={16} aria-hidden="true" />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '12px', fontWeight: 800, color: '#f8fafc', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {t.nearestPolice}
            </div>
            <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
              {policeSubtitle} · ~{walkingEtaMinutes} min walk
            </div>
          </div>
        </div>
        <span
          className="mono-num"
          style={{
            fontSize: '11px',
            fontWeight: 800,
            color: 'var(--haven-blue)',
            backgroundColor: 'rgba(59, 130, 246, 0.12)',
            padding: '2px 6px',
            borderRadius: '4px',
            border: '1px solid rgba(59, 130, 246, 0.3)',
            flexShrink: 0,
          }}
        >
          {formatDist(distanceMeters)}
        </span>
      </div>

      <div style={{ fontSize: '11px', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
        <strong style={{ color: '#fff' }}>{station.name}</strong> · {station.address} ·{' '}
        <span style={{ color: station.hoursConfidence === 'verified_24_7' ? 'var(--safe-emerald)' : 'var(--text-muted)' }}>
          {station.hoursConfidence === 'verified_24_7' ? '24/7 (OSM)' : 'Hours unknown'}
        </span>
        {station.confirmationStatus === 'unconfirmed' && (
          <span style={{ marginLeft: '6px', color: '#fde68a', fontWeight: 700 }}>(Unconfirmed)</span>
        )}
      </div>

      {isSparseOrFar && (
        <div
          data-testid="nearest-incomplete-warning"
          style={{ fontSize: '10px', color: '#fde68a', backgroundColor: 'rgba(245, 158, 11, 0.14)', border: '1px solid rgba(245, 158, 11, 0.35)', padding: '5px 8px', borderRadius: '6px' }}
        >
          Nearest mapped police station is {formatDist(distanceMeters)} away — list may be incomplete. Call 112 in an emergency.
        </div>
      )}

      {callFeedback && (
        <div style={{ fontSize: '10px', color: 'var(--safe-emerald)', backgroundColor: 'rgba(16,185,129,0.15)', padding: '3px 8px', borderRadius: '4px', display: 'flex', alignItems: 'center', gap: '4px', fontWeight: 700 }}>
          <Check size={11} aria-hidden="true" /> {callFeedback}
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        <a
          href={`tel:${cleanStationPhone}`}
          onClick={(e) => handleCall(e, cleanStationPhone, station.name)}
          className="btn-civic"
          style={{ flex: 1, justifyContent: 'center', gap: '5px', padding: '6px 8px', fontSize: '11px', fontWeight: 700, textDecoration: 'none', backgroundColor: 'rgba(59, 130, 246, 0.18)', borderColor: 'rgba(59, 130, 246, 0.4)', color: '#60a5fa' }}
        >
          <Phone size={12} aria-hidden="true" /> {callStationLabel}
        </a>
        <button
          type="button"
          onClick={() => onRerouteToPolice(station)}
          className="btn-civic"
          style={{ flex: 1, justifyContent: 'center', gap: '5px', padding: '6px 8px', fontSize: '11px', fontWeight: 700, backgroundColor: 'rgba(245, 158, 11, 0.18)', borderColor: 'rgba(245, 158, 11, 0.4)', color: 'var(--accent-amber)' }}
        >
          <Navigation size={12} aria-hidden="true" /> {rerouteLabel}
        </button>
        <a
          href={policeSmsHref}
          onClick={() => {
            void recordSosEvent({ channel: 'police_draft', coords: currentCoordinates, stationName: station.name });
          }}
          className="btn-civic"
          style={{ justifyContent: 'center', gap: '4px', padding: '6px 8px', fontSize: '11px', fontWeight: 700, textDecoration: 'none', backgroundColor: 'rgba(16, 185, 129, 0.14)', borderColor: 'rgba(16, 185, 129, 0.35)', color: '#6ee7b7' }}
          title="Open SMS draft with GPS & DIGIPIN (you must tap Send)"
        >
          <MessageSquare size={12} aria-hidden="true" /> SMS
        </a>
        <a
          href="tel:112"
          onClick={(e) => {
            void recordSosEvent({ channel: 'call_112', coords: currentCoordinates, stationName: station.name });
            handleCall(e, '112', 'National Emergency 112');
          }}
          className="btn-civic"
          style={{ justifyContent: 'center', gap: '4px', padding: '6px 8px', fontSize: '11px', fontWeight: 800, textDecoration: 'none', backgroundColor: 'rgba(239, 68, 68, 0.2)', borderColor: 'rgba(239, 68, 68, 0.5)', color: '#f87171' }}
        >
          <AlertOctagon size={12} aria-hidden="true" /> 112
        </a>
      </div>

      {/* Expandable Top 3 Police & Hospitals */}
      {hasExtras && (
        <>
          <button
            type="button"
            data-testid="toggle-more-help"
            aria-expanded={showMore}
            onClick={() => setShowMore(v => !v)}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              width: '100%',
              background: 'rgba(255, 255, 255, 0.04)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              borderRadius: '6px',
              padding: '5px 8px',
              color: 'var(--text-secondary)',
              fontSize: '10.5px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <span>
              More nearby ({topPolice.length}/5 police · {topHospitals.length}/5 hospitals)
            </span>
            {showMore ? <ChevronUp size={13} aria-hidden="true" /> : <ChevronDown size={13} aria-hidden="true" />}
          </button>

          {showMore && (
            <div data-testid="more-help-list" style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {extraPolice.map(item => renderCompactRow(item, 'police'))}
              {topHospitals.map(item => renderCompactRow(item, 'hospital'))}
              {(topPolice.length < 5 || topHospitals.length < 5) && (
                <div style={{ fontSize: '9.5px', color: 'var(--text-muted)', padding: '2px 4px' }}>
                  Fewer than 5 mapped results found nearby; showing what exists without inventing places.
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};
