import React, { useMemo, useState } from 'react';
import { useLiveShelters } from '../../services/liveShelterService';
import { SafeHaven, AppLanguage } from '../../types/routing';
import { getTranslation } from '../../services/localizationService';
import { initiateDirectCall, sanitizePhoneNumber } from '../../services/directActionService';
import { Shield, Phone, Navigation, AlertOctagon, Radio, Check } from 'lucide-react';

interface Props {
  currentCoordinates: [number, number] | null;
  onRerouteToPolice: (station: SafeHaven) => void;
  currentLanguage?: AppLanguage;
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
  currentLanguage = 'en'
}) => {
  const t = getTranslation(currentLanguage);
  const { havens: liveHavens } = useLiveShelters(currentCoordinates);

  const isNearPune = useMemo(() => {
    if (!currentCoordinates) return false;
    return (
      currentCoordinates[0] >= 18.2 && currentCoordinates[0] <= 18.9 &&
      currentCoordinates[1] >= 73.5 && currentCoordinates[1] <= 74.2
    );
  }, [currentCoordinates?.[0], currentCoordinates?.[1]]);

  // Dynamically compute closest police station in REAL TIME using currentCoordinates
  const { station, distanceMeters } = useMemo(() => {
    if (!currentCoordinates) {
      return { station: null as SafeHaven | null, distanceMeters: 0 };
    }
    // 1. Merge live Overpass police stations with verified directory
    const livePolice = liveHavens.filter(h => h.type === 'police');
    const existingIds = new Set(livePolice.map(p => p.id));
    
    // Only use Pune seed directory if commuter is within Pune metropolitan bounds
    const candidateDirectory = isNearPune ? VERIFIED_PUNE_POLICE_STATIONS : [];
    const allPolice = [...livePolice, ...candidateDirectory.filter(p => !existingIds.has(p.id))];

    if (allPolice.length === 0) {
      return {
        station: null as SafeHaven | null,
        distanceMeters: 0
      };
    }

    let closest = allPolice[0];
    let minDistMeters = Infinity;

    for (const p of allPolice) {
      let distMeters: number;
      if (p.coordinates) {
        const dLat = (p.coordinates[0] - currentCoordinates[0]) * 111000;
        const dLng = (p.coordinates[1] - currentCoordinates[1]) * 105000;
        distMeters = Math.sqrt(dLat * dLat + dLng * dLng);
      } else if (typeof p.distanceMeters === 'number') {
        distMeters = p.distanceMeters;
      } else {
        continue;
      }

      if (distMeters < minDistMeters) {
        minDistMeters = distMeters;
        closest = p;
      }
    }

    const minDistSq = minDistMeters === Infinity ? Infinity : minDistMeters * minDistMeters;

    return {
      station: closest as SafeHaven | null,
      distanceMeters: minDistSq === Infinity ? 0 : Math.round(Math.sqrt(minDistSq))
    };
  }, [currentCoordinates?.[0], currentCoordinates?.[1], liveHavens, isNearPune]);

  // Extract robust sanitized phone number for direct dialer and clipboard
  const cleanStationPhone = sanitizePhoneNumber(station?.contact || '112');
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

  if (!station) {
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
          gap: '10px'
        }}
      >
        <div style={{ fontSize: '12px', fontWeight: 700, color: '#fecaca' }}>
          {currentCoordinates ? 'No verified havens nearby. Call 112' : 'Set a starting point to locate nearby police stations. Emergency: 112'}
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
            cursor: 'pointer'
          }}
        >
          Call 112
        </button>
      </div>
    );
  }
  const walkingEtaMinutes = Math.max(1, Math.ceil(distanceMeters / 75));
  const drivingEtaMinutes = Math.max(1, Math.ceil(distanceMeters / 450));

  const policeSubtitle = isNearPune
    ? (currentLanguage === 'mr' ? 'पुणे शहर पोलीस बीट गस्त' : currentLanguage === 'hi' ? 'पुणे नगर पुलिस गश्ती दल' : 'Pune City Police Beat Patrol')
    : (currentLanguage === 'mr' ? 'स्थानिक पोलीस गस्त आणि 112 नियंत्रण कक्ष' : currentLanguage === 'hi' ? 'स्थानीय पुलिस गश्ती दल व 112 कंट्रोल' : 'Local Police Beat Patrol & ERSS 112');

  const callStationLabel = currentLanguage === 'mr'
    ? 'ठाण्यात कॉल करा'
    : currentLanguage === 'hi'
      ? 'थाने में कॉल करें'
      : 'Call Station';

  const rerouteLabel = currentLanguage === 'mr'
    ? 'मार्ग वळवा'
    : currentLanguage === 'hi'
      ? 'मार्ग बदलें'
      : 'Reroute Here';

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
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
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
            <div style={{ fontSize: '12px', fontWeight: 800, color: '#f8fafc', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span>{t.nearestPolice}</span>
              <span style={{ fontSize: '9px', fontWeight: 800, color: 'var(--safe-emerald)', backgroundColor: 'rgba(16, 185, 129, 0.15)', padding: '1px 6px', borderRadius: '4px', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                <Radio size={9} />
                DIRECTORY
              </span>
            </div>
            <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
              {policeSubtitle} · ~{walkingEtaMinutes} min walk ({drivingEtaMinutes} min PCR drive)
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span
            className="mono-num"
            style={{
              fontSize: '11px',
              fontWeight: 800,
              color: 'var(--haven-blue)',
              backgroundColor: 'rgba(59, 130, 246, 0.12)',
              padding: '2px 6px',
              borderRadius: '4px',
              border: '1px solid rgba(59, 130, 246, 0.3)'
            }}
          >
            {distanceMeters < 1000 ? `${distanceMeters}m` : `${(distanceMeters / 1000).toFixed(1)}km`}
          </span>
          <span
            style={{
              fontSize: '9px',
              fontWeight: 700,
              backgroundColor: 'rgba(16, 185, 129, 0.2)',
              color: 'var(--safe-emerald)',
              padding: '2px 6px',
              borderRadius: '4px',
              textTransform: 'uppercase'
            }}
          >
            {t.open24x7 || '24/7 OPEN'}
          </span>
        </div>
      </div>

      <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
        <strong style={{ color: '#fff' }}>{station.name}</strong> · {station.address}
      </div>

      {callFeedback && (
        <div style={{ fontSize: '10px', color: 'var(--safe-emerald)', backgroundColor: 'rgba(16,185,129,0.15)', padding: '3px 8px', borderRadius: '4px', display: 'flex', alignItems: 'center', gap: '4px', fontWeight: 700 }}>
          <Check size={11} /> {callFeedback}
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '2px' }}>
        {/* Direct Call to Station */}
        <a
          href={`tel:${cleanStationPhone}`}
          onClick={(e) => handleCall(e, cleanStationPhone, station.name)}
          className="btn-civic"
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            padding: '6px 10px',
            fontSize: '11px',
            fontWeight: 700,
            textDecoration: 'none',
            backgroundColor: 'rgba(59, 130, 246, 0.18)',
            borderColor: 'rgba(59, 130, 246, 0.4)',
            color: '#60a5fa'
          }}
          title={`Direct Call: ${station.name} (${cleanStationPhone})`}
        >
          <Phone size={12} />
          <span>{callStationLabel}</span>
        </a>

        {/* 1-Tap Emergency Reroute */}
        <button
          type="button"
          onClick={() => onRerouteToPolice(station)}
          className="btn-civic"
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            padding: '6px 10px',
            fontSize: '11px',
            fontWeight: 700,
            backgroundColor: 'rgba(245, 158, 11, 0.18)',
            borderColor: 'rgba(245, 158, 11, 0.4)',
            color: 'var(--accent-amber)'
          }}
          title="Directly reroute active journey to this police outpost via safest illuminated path"
        >
          <Navigation size={12} />
          <span>{rerouteLabel}</span>
        </button>

        {/* 112 National Emergency Helpline */}
        <a
          href="tel:112"
          onClick={(e) => handleCall(e, '112', 'National Emergency Police')}
          className="btn-civic"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '4px',
            padding: '6px 10px',
            fontSize: '11px',
            fontWeight: 800,
            textDecoration: 'none',
            backgroundColor: 'rgba(239, 68, 68, 0.2)',
            borderColor: 'rgba(239, 68, 68, 0.5)',
            color: '#f87171'
          }}
          title="Direct Call 112 All-India National Emergency Helpline"
        >
          <AlertOctagon size={12} />
          <span>112</span>
        </a>
      </div>
    </div>
  );
};
