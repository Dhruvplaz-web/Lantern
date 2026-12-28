import React, { useMemo, useState } from 'react';
import {
  useLiveShelters,
  getNearestHavensByFilter,
  isValidRealHospital
} from '../../services/liveShelterService';
import { SafeHaven, AppLanguage } from '../../types/routing';
import { getTranslation } from '../../services/localizationService';
import { initiateDirectCall, extractDirectPhoneNumber } from '../../services/directActionService';
import { Shield, Phone, Navigation, AlertOctagon, Radio, Check, HeartPulse } from 'lucide-react';

interface Props {
  currentCoordinates: [number, number];
  onRerouteToPolice: (station: SafeHaven) => void;
  currentLanguage?: AppLanguage;
  isGpsDenied?: boolean;
}

// Comprehensive Verified Pune Police Stations & Pink Chowkis Directory
const VERIFIED_PUNE_POLICE_STATIONS: SafeHaven[] = [
  {
    id: 'haven_police_hinjawadi',
    name: 'Hinjawadi Police Station & Women Helpdesk',
    type: 'police',
    coordinates: [18.5912, 73.7389],
    address: 'Near Shivaji Chowk, Hinjawadi Phase 1 IT Park, Pune',
    timing: '24/7 Active Beat Patrol & Pink Chowki',
    contact: '020-22934200 / 112',
    trustScore: 99,
    verifiedBy: 'Maharashtra Police',
    facilities: ['Armed Beat Guard', 'CCTV Network', 'Women Helpdesk', 'Wireless PCR Link']
  },
  {
    id: 'haven_police_wakad',
    name: 'Wakad Police Station & Pink Chowki',
    type: 'police',
    coordinates: [18.6015, 73.7650],
    address: 'Near Bhujbal Chowk Flyover, Wakad, Pimpri-Chinchwad',
    timing: '24/7 Active Patrol & Damini Squad Link',
    contact: '020-27278100 / 112',
    trustScore: 99,
    verifiedBy: 'PCMC Police Commissionerate',
    facilities: ['Dedicated Damini Squad Unit', 'Pink Women Helpdesk', '24/7 Patrol PCR Vans', 'Safe Hold Area']
  },
  {
    id: 'haven_police_baner',
    name: 'Baner Police Chowki (Chatushrungi Division)',
    type: 'police',
    coordinates: [18.5590, 73.7890],
    address: 'Baner High Street, near Balewadi Phata, Pune',
    timing: '24/7 Police Outpost & Night Beat',
    contact: '020-25652835 / 112',
    trustScore: 98,
    verifiedBy: 'Pune City Police',
    facilities: ['24/7 PCR Patrol', 'Emergency Women Desk', 'Direct Wireless Dispatch']
  },
  {
    id: 'haven_police_chatushrungi',
    name: 'Chatushrungi Police Station',
    type: 'police',
    coordinates: [18.5365, 73.8315],
    address: 'Senapati Bapat Road, Near Pune University Circle, Pune',
    timing: '24/7 Police Station',
    contact: '020-25652835 / 112',
    trustScore: 98,
    verifiedBy: 'Pune City Police',
    facilities: ['24/7 Control Room', 'Armed Sentries', 'Perimeter Floodlights', 'Women Assistance Cell']
  },
  {
    id: 'haven_police_deccan',
    name: 'Deccan Gymkhana Police Station (FC Road Beat)',
    type: 'police',
    coordinates: [18.5185, 73.8420],
    address: 'Prabhat Road / FC Road Junction, Deccan, Pune',
    timing: '24/7 Women Safety Helpdesk & Rapid PCR',
    contact: '020-25675005 / 112',
    trustScore: 99,
    verifiedBy: 'Pune City Police',
    facilities: ['24/7 Lady Police Officer', 'Damini Squad Patrol', 'CCTV Monitoring Room']
  },
  {
    id: 'haven_police_kothrud',
    name: 'Kothrud Police Station & Damini Squad Chowki',
    type: 'police',
    coordinates: [18.5085, 73.8040],
    address: 'Near Kothrud Stand, Paud Road, Pune',
    timing: '24/7 Police Station',
    contact: '020-25383500 / 112',
    trustScore: 98,
    verifiedBy: 'Pune City Police',
    facilities: ['24/7 Active Officers', 'Beat Van Dispatch', 'Lit Compound', 'Emergency Triage']
  },
  {
    id: 'haven_police_pimpri',
    name: 'Pimpri Police Station & PCR Hub',
    type: 'police',
    coordinates: [18.6250, 73.8020],
    address: 'Old Mumbai-Pune Highway, Pimpri Chowk',
    timing: '24/7 Police Station',
    contact: '020-27412323 / 112',
    trustScore: 98,
    verifiedBy: 'PCMC Police Commissionerate',
    facilities: ['24/7 Armed Sentry', 'Damini Patrol', 'CCTV Network']
  },
  {
    id: 'haven_police_ravet',
    name: 'Ravet-Kiwale Police Outpost (Expressway Link)',
    type: 'police',
    coordinates: [18.6480, 73.7380],
    address: 'Near Mukai Chowk, Ravet, Pune',
    timing: '24/7 Highway Patrol Chowki',
    contact: '020-27650100 / 112',
    trustScore: 97,
    verifiedBy: 'PCMC Police',
    facilities: ['Highway Patrol PCR', '24/7 Lighting', 'Emergency First Response']
  },
  {
    id: 'haven_police_swargate',
    name: 'Swargate Police Station',
    type: 'police',
    coordinates: [18.5015, 73.8580],
    address: 'Near Swargate Bus Stand & Metro Station, Pune',
    timing: '24/7 Police Station',
    contact: '020-24440100 / 112',
    trustScore: 98,
    verifiedBy: 'Pune City Police',
    facilities: ['Transit Beat Patrol', 'Women Helpdesk', '24/7 Sentry']
  }
];

export const NearestPoliceCard: React.FC<Props> = ({
  currentCoordinates,
  onRerouteToPolice,
  currentLanguage = 'en',
  isGpsDenied = false
}) => {
  const t = getTranslation(currentLanguage);
  const { havens: liveHavens, overpassLimited } = useLiveShelters(currentCoordinates);

  const isNearPune = useMemo(() => {
    return (
      currentCoordinates[0] >= 18.2 && currentCoordinates[0] <= 18.9 &&
      currentCoordinates[1] >= 73.5 && currentCoordinates[1] <= 74.2
    );
  }, [currentCoordinates[0], currentCoordinates[1]]);

  // Compute top 5 nearest police stations and top 5 nearest hospitals sorted by distance
  const { nearestPolice, nearestHospitals } = useMemo(() => {
    const livePolice = liveHavens.filter((h) => h.type === 'police');
    const seenIds = new Set(livePolice.map((p) => p.id));
    const seenNames = new Set(livePolice.map((p) => p.name.trim().toLowerCase()));

    const candidateDirectory = isNearPune ? VERIFIED_PUNE_POLICE_STATIONS : [];
    const uniqueDir = candidateDirectory.filter((p) => {
      const normName = p.name.trim().toLowerCase();
      if (seenIds.has(p.id) || seenNames.has(normName)) return false;
      seenIds.add(p.id);
      seenNames.add(normName);
      return true;
    });

    const allPolice = [...livePolice, ...uniqueDir];
    const policeTop5 = getNearestHavensByFilter(
      allPolice,
      currentCoordinates,
      (h) => h.type === 'police',
      5
    );
    const hospitalsTop5 = getNearestHavensByFilter(
      liveHavens,
      currentCoordinates,
      isValidRealHospital,
      5,
      true
    );

    return {
      nearestPolice: policeTop5,
      nearestHospitals: hospitalsTop5
    };
  }, [currentCoordinates[0], currentCoordinates[1], isNearPune, liveHavens]);

  const [callFeedback, setCallFeedback] = useState<string | null>(null);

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

  const formatDist = (meters: number) =>
    meters < 1000 ? `${meters}m` : `${(meters / 1000).toFixed(1)}km`;

  const policeSubtitle = isNearPune
    ? (currentLanguage === 'mr' ? 'पुणे शहर पोलीस बीट गस्त' : currentLanguage === 'hi' ? 'पुणे नगर पुलिस गश्ती दल' : 'Pune City Police Beat Patrol')
    : (currentLanguage === 'mr' ? 'स्थानिक पोलीस गस्त आणि 112 नियंत्रण कक्ष' : currentLanguage === 'hi' ? 'स्थानीय पुलिस गश्ती दल व 112 कंट्रोल' : 'Local Police Beat Patrol & ERSS 112');

  const rerouteLabel = currentLanguage === 'mr'
    ? 'मार्ग वळवा'
    : currentLanguage === 'hi'
      ? 'मार्ग बदलें'
      : 'Reroute';

  const formatSourceText = (item: SafeHaven): string => {
    if (item.verifiedBy) return `Verified by ${item.verifiedBy}`;
    if (item.sourceLabel) return `Source: ${item.sourceLabel}`;
    if (item.source === 'overpass') return 'Source: OpenStreetMap (Overpass)';
    if (item.source === 'spatial_store') return 'Source: OpenStreetMap & Backend Store';
    if (item.source === 'mappls') return 'Source: Mappls Nearby';
    return 'Source: Local Public POIs';
  };

  const renderFacilityRow = (item: SafeHaven & { computedDistanceMeters: number }, idx: number, kind: 'police' | 'hospital') => {
    const directPhone = extractDirectPhoneNumber(item.contact);
    const dist = Math.round(item.computedDistanceMeters);
    const walkMin = Math.max(1, Math.ceil(dist / 75));
    const accent = kind === 'police' ? '#60a5fa' : '#f87171';

    return (
      <div
        key={item.id}
        style={{
          backgroundColor: 'rgba(15, 23, 42, 0.45)',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          borderRadius: '8px',
          padding: '8px 10px',
          display: 'flex',
          flexDirection: 'column',
          gap: '6px'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px' }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: '11px', fontWeight: 700, color: '#f8fafc', lineHeight: 1.3, display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
              <span>
                <span style={{ color: accent, marginRight: '5px' }}>#{idx + 1}</span>
                {item.name}
              </span>
              {kind === 'hospital' && item.isEmergency && (
                <span style={{ fontSize: '8px', fontWeight: 800, backgroundColor: 'rgba(16, 185, 129, 0.18)', color: '#34d399', border: '1px solid rgba(16, 185, 129, 0.35)', padding: '0 4px', borderRadius: '3px' }}>
                  EMERGENCY
                </span>
              )}
            </div>
            <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '1px' }}>
              {item.address} · ~{walkMin} min walk · {formatSourceText(item)}
            </div>
          </div>
          <span
            className="mono-num"
            style={{
              fontSize: '10px',
              fontWeight: 800,
              color: accent,
              backgroundColor: kind === 'police' ? 'rgba(59, 130, 246, 0.14)' : 'rgba(239, 68, 68, 0.14)',
              padding: '2px 6px',
              borderRadius: '4px',
              border: kind === 'police' ? '1px solid rgba(59, 130, 246, 0.3)' : '1px solid rgba(239, 68, 68, 0.3)',
              whiteSpace: 'nowrap'
            }}
          >
            {formatDist(dist)}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          {directPhone ? (
            <a
              href={`tel:${directPhone}`}
              onClick={(e) => handleCall(e, directPhone, item.name)}
              className="btn-civic"
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '5px',
                padding: '4px 8px',
                fontSize: '10px',
                fontWeight: 700,
                textDecoration: 'none',
                backgroundColor: 'rgba(59, 130, 246, 0.16)',
                borderColor: 'rgba(59, 130, 246, 0.4)',
                color: '#93c5fd'
              }}
              title={`Direct Call: ${item.name} (${item.contact})`}
            >
              <Phone size={11} />
              <span>Call {directPhone}</span>
            </a>
          ) : (
            <a
              href="tel:112"
              onClick={(e) => handleCall(e, '112', 'Emergency Line 112')}
              className="btn-civic"
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '5px',
                padding: '4px 8px',
                fontSize: '10px',
                fontWeight: 700,
                textDecoration: 'none',
                backgroundColor: 'rgba(239, 68, 68, 0.16)',
                borderColor: 'rgba(239, 68, 68, 0.45)',
                color: '#fca5a5'
              }}
              title="No direct facility phone number on file — dials National Emergency Line 112"
            >
              <AlertOctagon size={11} />
              <span>Emergency Line (112)</span>
            </a>
          )}

          <button
            type="button"
            onClick={() => onRerouteToPolice(item)}
            className="btn-civic"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '4px',
              padding: '4px 10px',
              fontSize: '10px',
              fontWeight: 700,
              backgroundColor: 'rgba(245, 158, 11, 0.18)',
              borderColor: 'rgba(245, 158, 11, 0.4)',
              color: 'var(--accent-amber)'
            }}
            title={`Reroute safely to ${item.name}`}
          >
            <Navigation size={11} />
            <span>{rerouteLabel}</span>
          </button>
        </div>
      </div>
    );
  };

  return (
    <div
      style={{
        backgroundColor: 'rgba(30, 58, 138, 0.14)',
        border: '1px solid rgba(59, 130, 246, 0.35)',
        borderRadius: 'var(--radius-lg)',
        padding: '12px 14px',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        boxShadow: '0 2px 12px rgba(30, 58, 138, 0.15)',
        transition: 'border-color 0.2s ease'
      }}
    >
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <div
            style={{
              width: '28px',
              height: '28px',
              borderRadius: '6px',
              backgroundColor: 'rgba(59, 130, 246, 0.25)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--haven-blue)'
            }}
          >
            <Shield size={16} />
          </div>
          <div>
            <div style={{ fontSize: '12px', fontWeight: 800, color: '#f8fafc', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              <span>{t.nearestPolice} &amp; Hospitals</span>
              <span style={{ fontSize: '9px', fontWeight: 800, color: 'var(--safe-emerald)', backgroundColor: 'rgba(16, 185, 129, 0.15)', padding: '1px 6px', borderRadius: '4px', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                <Radio size={9} />
                SORTED BY DISTANCE
              </span>
            </div>
            <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
              {policeSubtitle}
            </div>
          </div>
        </div>

        <a
          href="tel:112"
          onClick={(e) => handleCall(e, '112', 'Emergency Line 112')}
          className="btn-civic"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            padding: '4px 8px',
            fontSize: '10px',
            fontWeight: 800,
            textDecoration: 'none',
            backgroundColor: 'rgba(239, 68, 68, 0.2)',
            borderColor: 'rgba(239, 68, 68, 0.5)',
            color: '#f87171',
            whiteSpace: 'nowrap'
          }}
          title="Call National Emergency Line 112"
        >
          <AlertOctagon size={11} />
          <span>Emergency 112</span>
        </a>
      </div>

      {/* Status notices */}
      {isGpsDenied && (
        <div style={{ fontSize: '10px', color: '#fde68a', backgroundColor: 'rgba(245, 158, 11, 0.14)', border: '1px solid rgba(245, 158, 11, 0.35)', padding: '5px 8px', borderRadius: '6px' }}>
          GPS denied — showing nearest services for your selected starting area.
        </div>
      )}

      {overpassLimited && (
        <div style={{ fontSize: '10px', color: '#bfdbfe', backgroundColor: 'rgba(59, 130, 246, 0.14)', border: '1px solid rgba(59, 130, 246, 0.35)', padding: '5px 8px', borderRadius: '6px' }}>
          Live OSM fallback rate-limited — showing cached &amp; backend directory records.
        </div>
      )}

      {((nearestPolice[0]?.computedDistanceMeters ?? Infinity) > 3000 || (nearestHospitals[0]?.computedDistanceMeters ?? Infinity) > 3000) && (
        <div
          style={{
            fontSize: '10px',
            color: '#fecaca',
            backgroundColor: 'rgba(239, 68, 68, 0.14)',
            border: '1px solid rgba(239, 68, 68, 0.4)',
            padding: '6px 8px',
            borderRadius: '6px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px'
          }}
        >
          <span>
            Nearest result is over 3 km away — local directory list may be incomplete. Call 112 in an emergency.
          </span>
          <a
            href="tel:112"
            onClick={(e) => handleCall(e, '112', 'Emergency Line 112')}
            style={{
              padding: '4px 8px',
              borderRadius: '5px',
              backgroundColor: 'rgba(239, 68, 68, 0.35)',
              border: '1px solid rgba(239, 68, 68, 0.65)',
              color: '#fff',
              fontSize: '10px',
              fontWeight: 800,
              textDecoration: 'none',
              whiteSpace: 'nowrap'
            }}
          >
            Call 112
          </a>
        </div>
      )}

      {callFeedback && (
        <div style={{ fontSize: '10px', color: 'var(--safe-emerald)', backgroundColor: 'rgba(16,185,129,0.15)', padding: '3px 8px', borderRadius: '4px', display: 'flex', alignItems: 'center', gap: '4px', fontWeight: 700 }}>
          <Check size={11} /> {callFeedback}
        </div>
      )}

      {/* 5 Nearest Police Stations */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '10px', fontWeight: 800, color: '#93c5fd', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <Shield size={11} /> Nearest Police Stations ({nearestPolice.length}/5)
          </span>
        </div>

        {nearestPolice.length === 0 ? (
          <div style={{ fontSize: '11px', color: '#fecaca', backgroundColor: 'rgba(239, 68, 68, 0.12)', border: '1px solid rgba(239, 68, 68, 0.3)', borderRadius: '6px', padding: '8px 10px' }}>
            No police stations indexed nearby. Dial Emergency Line 112.
          </div>
        ) : (
          nearestPolice.map((p, idx) => renderFacilityRow(p, idx, 'police'))
        )}

        {nearestPolice.length > 0 && nearestPolice.length < 5 && (
          <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
            Showing {nearestPolice.length} indexed police station{nearestPolice.length === 1 ? '' : 's'} within search range (fewer than 5 indexed — list may be incomplete).
          </div>
        )}
      </div>

      {/* 5 Nearest Hospitals */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', paddingTop: '6px', borderTop: '1px solid rgba(255, 255, 255, 0.08)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '10px', fontWeight: 800, color: '#fca5a5', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <HeartPulse size={11} /> Nearest Hospitals ({nearestHospitals.length}/5)
          </span>
        </div>

        {nearestHospitals.length === 0 ? (
          <div style={{ fontSize: '11px', color: '#fecaca', backgroundColor: 'rgba(239, 68, 68, 0.12)', border: '1px solid rgba(239, 68, 68, 0.3)', borderRadius: '6px', padding: '8px 10px' }}>
            No hospitals indexed nearby. Dial Emergency Line 112 (or 108 Ambulance).
          </div>
        ) : (
          nearestHospitals.map((h, idx) => renderFacilityRow(h, idx, 'hospital'))
        )}

        {nearestHospitals.length > 0 && nearestHospitals.length < 5 && (
          <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
            Showing {nearestHospitals.length} indexed hospital{nearestHospitals.length === 1 ? '' : 's'} within search range (fewer than 5 indexed — list may be incomplete).
          </div>
        )}
      </div>

      {/* OpenStreetMap Attribution */}
      <div style={{ fontSize: '9px', color: 'var(--text-muted)', borderTop: '1px solid rgba(255, 255, 255, 0.06)', paddingTop: '6px' }}>
        POI data ©{' '}
        <a
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noopener noreferrer"
          style={{ color: '#93c5fd', textDecoration: 'underline' }}
        >
          OpenStreetMap contributors
        </a>{' '}
        (ODbL) &amp; public emergency directories.
      </div>
    </div>
  );
};
