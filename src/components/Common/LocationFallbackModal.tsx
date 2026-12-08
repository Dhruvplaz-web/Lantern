import React, { useState } from 'react';
import { PuneLocation, searchPuneLocations } from '../../services/geocodingService';
import { MapPin, Navigation, Crosshair, Search, X, AlertTriangle, ShieldAlert } from 'lucide-react';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSelectLocation: (location: PuneLocation) => void;
  onPickOnMap: () => void;
  onRetryGps: () => void;
  targetField?: 'origin' | 'destination';
  errorMessage?: string | null;
}

const MAJOR_METRO_HUBS_INDIA: PuneLocation[] = [
  {
    id: 'loc_delhi_cp',
    name: 'Connaught Place (Rajiv Chowk)',
    subtitle: 'Central Metro Interchange, New Delhi',
    coordinates: [28.6315, 77.2167],
    category: 'transit'
  },
  {
    id: 'loc_mumbai_bkc',
    name: 'Bandra-Kurla Complex (BKC)',
    subtitle: 'Financial Hub & Corporate Center, Mumbai',
    coordinates: [19.0657, 72.8687],
    category: 'it_hub'
  },
  {
    id: 'loc_bengaluru_koramangala',
    name: 'Koramangala 5th Block',
    subtitle: 'Intermediate Ring Road, Bengaluru',
    coordinates: [12.9352, 77.6245],
    category: 'landmark'
  },
  {
    id: 'loc_hyderabad_hitec',
    name: 'Cyber Towers, Hitec City',
    subtitle: 'Madhapur IT Corridor, Hyderabad',
    coordinates: [17.4504, 78.3808],
    category: 'it_hub'
  },
  {
    id: 'loc_pune_hinjawadi',
    name: 'Hinjawadi Infotech Park Phase 1',
    subtitle: 'Rajiv Gandhi Infotech Park, Pune',
    coordinates: [18.5912, 73.7389],
    category: 'it_hub'
  },
  {
    id: 'loc_kolkata_parkstreet',
    name: 'Park Street Metro Hub',
    subtitle: 'Central Arterial, Kolkata, West Bengal',
    coordinates: [22.5535, 88.3518],
    category: 'transit'
  },
  {
    id: 'loc_chennai_central',
    name: 'Puratchi Thalaivar Dr. MGR Central Station',
    subtitle: 'Central Metro & Rail Terminal, Chennai',
    coordinates: [13.0827, 80.2707],
    category: 'transit'
  },
  {
    id: 'loc_ahmedabad_sghighway',
    name: 'SG Highway Business Corridor',
    subtitle: 'Near ISKCON Cross Road, Ahmedabad',
    coordinates: [23.0298, 72.5074],
    category: 'landmark'
  }
];

export const LocationFallbackModal: React.FC<Props> = ({
  isOpen,
  onClose,
  onSelectLocation,
  onPickOnMap,
  onRetryGps,
  targetField = 'origin',
  errorMessage
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PuneLocation[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  if (!isOpen) return null;

  const handleSearchChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const query = e.target.value;
    setSearchQuery(query);

    if (query.trim().length >= 2) {
      setIsSearching(true);
      try {
        const res = await searchPuneLocations(query);
        setSearchResults(res);
      } finally {
        setIsSearching(false);
      }
    } else {
      setSearchResults([]);
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.78)',
        backdropFilter: 'blur(8px)',
        zIndex: 5000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '12px',
        animation: 'fadeIn 0.15s ease-out'
      }}
      onClick={onClose}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 'min(520px, 94vw)',
          backgroundColor: 'var(--surface-elevated)',
          border: '1px solid var(--border-medium)',
          borderRadius: '16px',
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.65)',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          maxHeight: '90vh'
        }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            backgroundColor: 'var(--surface-card)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '34px',
                height: '34px',
                borderRadius: '8px',
                backgroundColor: 'rgba(239, 68, 68, 0.15)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--danger-crimson, #ef4444)'
              }}
            >
              <AlertTriangle size={18} />
            </div>
            <div>
              <div style={{ fontSize: '14px', fontWeight: 800, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span>GPS Location Not Fetched</span>
                <span style={{ fontSize: '9px', fontWeight: 800, textTransform: 'uppercase', padding: '1px 5px', borderRadius: '4px', backgroundColor: 'rgba(239, 68, 68, 0.2)', color: 'var(--danger-crimson, #ef4444)' }}>
                  Signal Blocked
                </span>
              </div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                Set {targetField === 'origin' ? 'Starting Point' : 'Destination'} manually or allow device permission
              </div>
            </div>
          </div>

          <button
            onClick={onClose}
            className="btn-civic"
            style={{ padding: '6px', borderRadius: '6px', color: 'var(--text-muted)' }}
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        {/* GPS Alert Troubleshooting Callout */}
        <div
          style={{
            margin: '12px 16px 0',
            padding: '12px 14px',
            backgroundColor: 'rgba(239, 68, 68, 0.08)',
            border: '1px solid rgba(239, 68, 68, 0.3)',
            borderRadius: '10px',
            display: 'flex',
            alignItems: 'flex-start',
            gap: '10px'
          }}
        >
          <ShieldAlert size={18} color="var(--danger-crimson, #ef4444)" style={{ flexShrink: 0, marginTop: '2px' }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-primary)' }}>
              Why wasn't my location detected?
            </div>
            <p style={{ fontSize: '11px', color: 'var(--text-muted)', margin: '4px 0 0', lineHeight: 1.45 }}>
              {errorMessage || 'Your browser blocked location access, or the device GPS timed out. If you clicked "Block", tap the lock icon 🔒 in your browser URL bar to allow location access, then click "Retry Live GPS".'}
            </p>
          </div>
        </div>

        {/* 2 Hero Primary Actions: Retry Live GPS & Pick on Map */}
        <div style={{ padding: '12px 16px 8px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))', gap: '10px' }}>
          <button
            type="button"
            onClick={() => {
              onClose();
              onRetryGps();
            }}
            className="btn-civic btn-primary-amber"
            style={{
              padding: '10px 12px',
              fontSize: '12px',
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              borderRadius: '8px'
            }}
          >
            <Navigation size={15} />
            <span>Retry Live GPS</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onPickOnMap();
            }}
            className="btn-civic"
            style={{
              padding: '10px 12px',
              fontSize: '12px',
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              borderRadius: '8px',
              borderColor: 'var(--border-medium)'
            }}
          >
            <Crosshair size={15} color="var(--accent-amber)" />
            <span>Pin on City Map</span>
          </button>
        </div>

        {/* Search Bar */}
        <div style={{ padding: '6px 16px 8px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              backgroundColor: 'var(--surface-card)',
              border: '1px solid var(--border-medium)',
              borderRadius: '8px',
              padding: '8px 12px'
            }}
          >
            <Search size={14} color="var(--text-muted)" />
            <input
              type="text"
              placeholder="Search any Indian address, city, station, or landmark..."
              value={searchQuery}
              onChange={handleSearchChange}
              style={{
                background: 'transparent',
                border: 'none',
                outline: 'none',
                width: '100%',
                fontSize: '14px',
                color: 'var(--text-primary)'
              }}
            />
            {isSearching && (
              <span style={{ fontSize: '10px', color: 'var(--accent-amber)' }}>Searching...</span>
            )}
          </div>
        </div>

        {/* Results or Major Metro Hubs */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '6px 16px 16px', WebkitOverflowScrolling: 'touch' }}>
          <div style={{ fontSize: '10px', fontWeight: 800, textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '8px', letterSpacing: '0.05em' }}>
            {searchResults.length > 0 ? `Search Results (${searchResults.length})` : 'Popular National Transit Hubs'}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {(searchResults.length > 0 ? searchResults : MAJOR_METRO_HUBS_INDIA).map(loc => (
              <div
                key={loc.id}
                onClick={() => {
                  onSelectLocation(loc);
                  onClose();
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '10px 12px',
                  backgroundColor: 'var(--surface-card)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: '8px',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease'
                }}
                onMouseEnter={e => {
                  (e.currentTarget as HTMLElement).style.borderColor = 'var(--accent-amber)';
                  (e.currentTarget as HTMLElement).style.backgroundColor = 'var(--surface-hover)';
                }}
                onMouseLeave={e => {
                  (e.currentTarget as HTMLElement).style.borderColor = 'var(--border-subtle)';
                  (e.currentTarget as HTMLElement).style.backgroundColor = 'var(--surface-card)';
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1, marginRight: '8px' }}>
                  <div
                    style={{
                      width: '28px',
                      height: '28px',
                      borderRadius: '6px',
                      backgroundColor: 'rgba(255, 255, 255, 0.05)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: 'var(--accent-amber)',
                      flexShrink: 0
                    }}
                  >
                    <MapPin size={14} />
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {loc.name}
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {loc.subtitle}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  className="btn-civic"
                  style={{
                    padding: '4px 8px',
                    fontSize: '11px',
                    fontWeight: 700,
                    color: 'var(--accent-amber)',
                    borderColor: 'var(--accent-amber)',
                    flexShrink: 0
                  }}
                >
                  Select
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
