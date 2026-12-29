import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import { Navigation } from 'lucide-react';
import { ShiftEmployeeRecord } from './enterpriseCsv';

interface Props {
  roster: ShiftEmployeeRecord[];
  selectedEmp: ShiftEmployeeRecord | null;
  onSelectEmp: (emp: ShiftEmployeeRecord) => void;
  focusTrigger: number;
}

export const EnterpriseFleetMap: React.FC<Props> = ({
  roster,
  selectedEmp,
  onSelectEmp,
  focusTrigger
}) => {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersGroupRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [18.55, 73.81],
      zoom: 12,
      zoomControl: true,
      attributionControl: true
    });

    // Use OpenStreetMap standard tiles cleanly under ODbL terms with visible attribution
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19
    }).addTo(map);

    markersGroupRef.current = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => map.invalidateSize())
        : null;
    if (resizeObserver && mapContainerRef.current) {
      resizeObserver.observe(mapContainerRef.current);
    }

    return () => {
      resizeObserver?.disconnect();
      map.remove();
      mapInstanceRef.current = null;
      markersGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapInstanceRef.current;
    const group = markersGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const bounds: [number, number][] = [];

    roster.forEach((emp) => {
      if (!emp.coordinates) return;
      bounds.push(emp.coordinates);

      const isAlert = emp.status === 'deviation_alert';
      const isArrived = emp.status === 'safe_arrival';
      const color = isAlert ? '#ef4444' : isArrived ? '#3b82f6' : '#10b981';

      const geofenceCircle = L.circle(emp.coordinates, {
        radius: isAlert ? 90 : 50,
        color,
        weight: 1.5,
        fillColor: color,
        fillOpacity: isAlert ? 0.25 : 0.12,
        dashArray: isAlert ? '4, 4' : undefined
      });
      group.addLayer(geofenceCircle);

      const marker = L.circleMarker(emp.coordinates, {
        radius: selectedEmp?.id === emp.id ? 9 : 7,
        color: '#ffffff',
        weight: 2,
        fillColor: color,
        fillOpacity: 1
      });
      marker.on('click', () => onSelectEmp(emp));
      marker.bindTooltip(
        `${emp.cabNumber} · ${emp.employeeName} (${emp.crossTrackMeters === null ? 'Deviation not provided' : `${emp.crossTrackMeters}m`})`,
        { sticky: true }
      );
      group.addLayer(marker);
    });

    if (bounds.length > 0) {
      map.fitBounds(L.latLngBounds(bounds), { padding: [30, 30], maxZoom: 14 });
    }
  }, [roster, selectedEmp?.id, onSelectEmp]);

  useEffect(() => {
    if (selectedEmp?.coordinates && mapInstanceRef.current) {
      mapInstanceRef.current.flyTo(selectedEmp.coordinates, 15, { animate: true, duration: 0.6 });
    }
  }, [selectedEmp?.id, focusTrigger]);

  const mappedCount = roster.filter((r) => Boolean(r.coordinates)).length;

  return (
    <div
      style={{
        backgroundColor: 'var(--surface-elevated, #16181f)',
        borderRadius: '12px',
        border: '1px solid rgba(255, 255, 255, 0.08)',
        padding: '14px',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px'
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <div
            style={{
              width: '26px',
              height: '26px',
              borderRadius: '6px',
              backgroundColor: 'rgba(59, 130, 246, 0.2)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#60a5fa'
            }}
          >
            <Navigation size={14} />
          </div>
          <span style={{ fontSize: '13px', fontWeight: 800, color: 'var(--text-primary)' }}>
            Fleet Map ({mappedCount}/{roster.length} plotted)
          </span>
        </div>
        <span
          style={{
            fontSize: '10px',
            fontWeight: 800,
            padding: '2px 8px',
            borderRadius: '9999px',
            backgroundColor: 'rgba(245, 158, 11, 0.14)',
            color: '#fbbf24',
            border: '1px solid rgba(245, 158, 11, 0.35)'
          }}
        >
          DEMO / SESSION MAP · OSM TILES
        </span>
      </div>

      {mappedCount === 0 && (
        <div
          style={{
            padding: '8px 10px',
            borderRadius: '6px',
            backgroundColor: 'rgba(245, 158, 11, 0.1)',
            border: '1px solid rgba(245, 158, 11, 0.3)',
            fontSize: '11px',
            color: '#fde68a'
          }}
        >
          No coordinates provided for the current filtered rows. Showing default Pune view.
        </div>
      )}

      <div
        ref={mapContainerRef}
        aria-label="Enterprise fleet map with OpenStreetMap attribution"
        style={{
          width: '100%',
          height: '240px',
          borderRadius: '10px',
          overflow: 'hidden',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          position: 'relative'
        }}
      />
    </div>
  );
};
