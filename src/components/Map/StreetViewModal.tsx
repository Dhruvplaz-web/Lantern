import React, { useEffect } from 'react';
import { X, Eye, MapPin, ExternalLink } from 'lucide-react';

export interface StreetViewData {
  title: string;
  locationName: string;
  coordinates: [number, number];
  /** Router's lighting ESTIMATE (0-100) from road type and limited city data; null if unknown. */
  lightingEstimate: number | null;
}

interface Props {
  isOpen: boolean;
  data: StreetViewData | null;
  onClose: () => void;
}

export const StreetViewModal: React.FC<Props> = ({ isOpen, data, onClose }) => {
  // Close on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !data) return null;

  const [lat, lng] = data.coordinates;
  const googleStreetViewUrl = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat},${lng}`;

  const lit = data.lightingEstimate;

  return (
    <div
      className="modal-overlay"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="street-view-title"
    >
      <div
        className="modal-dialog"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '520px', padding: '0', overflow: 'hidden', backgroundColor: 'var(--surface-elevated)', border: '1px solid var(--border-subtle)' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', padding: '16px 20px 8px' }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: 'var(--accent-amber)', fontWeight: 700 }}>
              <MapPin size={13} />
              <span>{data.locationName}</span>
            </div>
            <h3 id="street-view-title" style={{ fontSize: '17px', fontWeight: 800, margin: '4px 0 0', color: 'var(--text-primary)' }}>
              {data.title}
            </h3>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            style={{ width: '32px', height: '32px', flexShrink: 0, borderRadius: '50%', backgroundColor: 'var(--surface-card)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
          >
            <X size={16} />
          </button>
        </div>

        <div style={{ padding: '8px 20px 16px' }}>
          <div style={{ backgroundColor: 'var(--surface-card)', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-md)', padding: '10px', textAlign: 'center', marginBottom: '12px' }}>
            <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
              Street lighting (estimate)
            </div>
            <div className="mono-num" style={{ fontSize: '18px', fontWeight: 800, color: 'var(--text-primary)', marginTop: '2px' }}>
              {lit !== null ? `${lit}%` : 'Unknown'}
            </div>
          </div>

          <p data-testid="street-view-disclaimer" style={{ fontSize: '11px', color: 'var(--text-secondary)', lineHeight: 1.5, margin: '0 0 14px' }}>
            Lantern has no street-level photos, CCTV counts or field audits for this road. The lighting figure is an estimate
            from road type and limited city lighting data. Open real street imagery below to look for yourself.
          </p>

          <div style={{ display: 'flex', gap: '8px' }}>
            <a
              href={googleStreetViewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-civic btn-primary-amber"
              style={{ flex: 1, padding: '10px 14px', fontSize: '12px', textDecoration: 'none' }}
            >
              <Eye size={14} />
              <span>Open Google Street View</span>
              <ExternalLink size={12} />
            </a>
            <button onClick={onClose} className="btn-civic" style={{ padding: '10px 16px', fontSize: '12px' }}>
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default StreetViewModal;
