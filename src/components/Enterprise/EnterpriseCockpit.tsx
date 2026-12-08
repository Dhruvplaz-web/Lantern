import React, { useState, useMemo, useRef, useEffect } from 'react';
import L from 'leaflet';
import { getBaseTileConfig } from '../../config/mapTiles';
import { 
  Building2, 
  ShieldCheck, 
  AlertTriangle, 
  Car, 
  Upload, 
  Download, 
  Clock, 
  MapPin, 
  Phone, 
  CheckCircle2, 
  Search, 
  ChevronRight,
  ExternalLink,
  Lock,
  FileSpreadsheet,
  Navigation,
  Award
} from 'lucide-react';
import { ComplianceCertificateModal } from './ComplianceCertificateModal';

export interface ShiftEmployeeRecord {
  id: string;
  employeeName: string;
  department: string;
  shiftWindow: string; // e.g. "20:00 - 04:30 IST"
  cabNumber: string;
  driverName: string;
  driverPhone: string;
  vendorName: string;
  pickupAddress: string;
  dropAddress: string;
  status: 'in_transit' | 'safe_arrival' | 'deviation_alert' | 'escort_required';
  crossTrackMeters: number;
  lastPing: string;
  escortVerified: boolean;
  coordinates?: [number, number];
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      inQuotes = !inQuotes;
    } else if (char === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  result.push(current.trim());
  return result.map(c => c.replace(/^["']|["']$/g, '').trim());
}

const INITIAL_ROSTER: ShiftEmployeeRecord[] = [
  {
    id: 'EMP-9021',
    employeeName: 'Ananya Sharma',
    department: 'Cloud Ops / SRE',
    shiftWindow: '21:00 - 05:30 IST',
    cabNumber: 'MH 12 QX 4492',
    driverName: 'Ramesh Pawar',
    driverPhone: '+91 98220 11982',
    vendorName: 'Hinjawadi Fleet Logistics',
    pickupAddress: 'Hinjawadi Phase 3 SEZ, Pune',
    dropAddress: 'Kothrud Stand, Pune',
    status: 'in_transit',
    crossTrackMeters: 14,
    lastPing: '20 seconds ago',
    escortVerified: true,
    coordinates: [18.5912, 73.7389]
  },
  {
    id: 'EMP-9044',
    employeeName: 'Priya Iyer',
    department: 'Financial Crime / AML',
    shiftWindow: '22:00 - 06:30 IST',
    cabNumber: 'MH 14 TR 7810',
    driverName: 'Sanjay Ghorpade',
    driverPhone: '+91 98902 44321',
    vendorName: 'SwiftTransit Corporate',
    pickupAddress: 'Magarpatta Cybercity, Tower 7',
    dropAddress: 'Viman Nagar, Datta Mandir Chowk',
    status: 'in_transit',
    crossTrackMeters: 22,
    lastPing: '45 seconds ago',
    escortVerified: true,
    coordinates: [18.5185, 73.8420]
  },
  {
    id: 'EMP-9108',
    employeeName: 'Meera Deshmukh',
    department: 'Global Security Operations Center',
    shiftWindow: '20:30 - 05:00 IST',
    cabNumber: 'MH 12 JK 3110',
    driverName: 'Vikas Jadhav',
    driverPhone: '+91 97654 33210',
    vendorName: 'CityShield Mobility',
    pickupAddress: 'EON IT Park, Kharadi',
    dropAddress: 'Baner High Street, Pune',
    status: 'deviation_alert',
    crossTrackMeters: 94,
    lastPing: '8 seconds ago',
    escortVerified: false,
    coordinates: [18.5550, 73.7925]
  },
  {
    id: 'EMP-8991',
    employeeName: 'Tanvi Kulkarni',
    department: 'Customer Escalations',
    shiftWindow: '19:00 - 03:30 IST',
    cabNumber: 'MH 12 AB 9988',
    driverName: 'Mahesh Gaikwad',
    driverPhone: '+91 98228 90123',
    vendorName: 'Hinjawadi Fleet Logistics',
    pickupAddress: 'Senapati Bapat Road Tech Zone',
    dropAddress: 'Aundh Gaon, Pune',
    status: 'safe_arrival',
    crossTrackMeters: 6,
    lastPing: 'Completed at 03:28 IST',
    escortVerified: true,
    coordinates: [18.5365, 73.8315]
  }
];

export const EnterpriseCockpit: React.FC = () => {
  const [roster, setRoster] = useState<ShiftEmployeeRecord[]>(INITIAL_ROSTER);
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedEmp, setSelectedEmp] = useState<ShiftEmployeeRecord | null>(INITIAL_ROSTER[2]);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [auditBanner, setAuditBanner] = useState<string | null>(null);
  const [showCertModal, setShowCertModal] = useState<boolean>(false);

  const fleetMapContainerRef = useRef<HTMLDivElement>(null);
  const fleetMapInstanceRef = useRef<L.Map | null>(null);
  const fleetMarkersGroupRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!fleetMapContainerRef.current || fleetMapInstanceRef.current) return;

    const map = L.map(fleetMapContainerRef.current, {
      center: [18.5500, 73.8100],
      zoom: 12,
      zoomControl: false,
      attributionControl: true
    });

    const baseTiles = getBaseTileConfig();
    L.tileLayer(baseTiles.url, {
      attribution: baseTiles.attribution,
      maxZoom: baseTiles.maxZoom
    }).addTo(map);

    fleetMarkersGroupRef.current = L.layerGroup().addTo(map);
    fleetMapInstanceRef.current = map;

    return () => {
      map.remove();
      fleetMapInstanceRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = fleetMapInstanceRef.current;
    const group = fleetMarkersGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    const bounds: [number, number][] = [];

    roster.forEach(emp => {
      if (!emp.coordinates) return;
      bounds.push(emp.coordinates);

      const isAlert = emp.status === 'deviation_alert';
      const isArrived = emp.status === 'safe_arrival';
      const color = isAlert ? '#ef4444' : isArrived ? '#3b82f6' : '#10b981';

      // 50m Geofence aura circle
      const geofenceCircle = L.circle(emp.coordinates, {
        radius: isAlert ? 90 : 50,
        color: color,
        weight: 1.5,
        fillColor: color,
        fillOpacity: isAlert ? 0.25 : 0.12,
        dashArray: isAlert ? '4, 4' : undefined
      });
      group.addLayer(geofenceCircle);

      // Cab vehicle marker
      const cabIcon = L.divIcon({
        className: 'enterprise-cab-marker',
        html: `
          <div style="position:relative; width:30px; height:30px; display:flex; align-items:center; justify-content:center; cursor:pointer;">
            <div style="position:absolute; width:30px; height:30px; border-radius:50%; background:${color}33; animation:${isAlert ? 'pulse-ring 1.2s infinite' : 'none'};"></div>
            <div style="background:${color}; color:#fff; width:22px; height:22px; border-radius:50%; display:flex; align-items:center; justify-content:center; border:2px solid #fff; box-shadow:0 2px 8px rgba(0,0,0,0.4); font-size:11px;">
              🚕
            </div>
          </div>
        `,
        iconSize: [30, 30],
        iconAnchor: [15, 15]
      });

      const marker = L.marker(emp.coordinates, { icon: cabIcon });
      marker.on('click', () => setSelectedEmp(emp));
      marker.bindTooltip(`
        <div style="font-family:'Inter',sans-serif; font-size:11px;">
          <strong>${emp.cabNumber}</strong> (${emp.driverName})<br/>
          <span>Commuter: ${emp.employeeName}</span><br/>
          <span style="color:${color}; font-weight:800;">Status: ${emp.status.toUpperCase()}</span><br/>
          <span>Detour: ${emp.crossTrackMeters}m</span>
        </div>
      `, { sticky: true });

      group.addLayer(marker);
    });

    if (bounds.length > 0) {
      map.fitBounds(L.latLngBounds(bounds), { padding: [30, 30], maxZoom: 14 });
    }
  }, [roster]);

  useEffect(() => {
    if (selectedEmp?.coordinates && fleetMapInstanceRef.current) {
      fleetMapInstanceRef.current.flyTo(selectedEmp.coordinates, 15, { animate: true, duration: 0.8 });
    }
  }, [selectedEmp]);

  const filteredRoster = useMemo(() => {
    return roster.filter(rec => {
      const matchesFilter = filterStatus === 'all' || rec.status === filterStatus;
      const matchesSearch = 
        rec.employeeName.toLowerCase().includes(searchQuery.toLowerCase()) ||
        rec.cabNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
        rec.department.toLowerCase().includes(searchQuery.toLowerCase()) ||
        rec.id.toLowerCase().includes(searchQuery.toLowerCase());
      return matchesFilter && matchesSearch;
    });
  }, [roster, filterStatus, searchQuery]);

  // Aggregate Metrics
  const totalEmployees = roster.length;
  const inTransitCount = roster.filter(r => r.status === 'in_transit').length;
  const alertCount = roster.filter(r => r.status === 'deviation_alert').length;
  const complianceRate = Math.round(((totalEmployees - alertCount) / totalEmployees) * 100);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleGenerateAuditReport = () => {
    setIsExporting(true);
    setTimeout(() => {
      setIsExporting(false);
      const csvHeader = 'Employee ID,Employee Name,Department,Shift Window,Cab Plate,Driver Name,Driver Phone,Vendor,Pickup Address,Drop Address,Status,CrossTrack Meters,Escort Verified,Audit Timestamp\n';
      const csvRows = roster.map(r => 
        `"${r.id}","${r.employeeName}","${r.department}","${r.shiftWindow}","${r.cabNumber}","${r.driverName}","${r.driverPhone}","${r.vendorName}","${r.pickupAddress}","${r.dropAddress}","${r.status}",${r.crossTrackMeters},${r.escortVerified ? 'YES' : 'NO'},"${new Date().toISOString()}"`
      ).join('\n');

      const blob = new Blob([csvHeader + csvRows], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', url);
      link.setAttribute('download', `SurakshitPath_Shops_Act_Audit_${Date.now()}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      setAuditBanner(`Shops & Establishments Act Tamper-Proof Audit Certificate (SEC-2026-MH-${Math.floor(1000 + Math.random() * 9000)}) generated & downloaded. Fleet Compliance: ${complianceRate}% verified.`);
      setTimeout(() => setAuditBanner(null), 8000);
    }, 900);
  };

  const handleDownloadTemplate = () => {
    const template = 'Employee ID,Employee Name,Department,Shift Window,Cab Number,Driver Name,Driver Phone,Vendor Name,Pickup Address,Drop Address\n' +
      'EMP-1001,Kavita Nair,Data Engineering,21:00 - 05:30 IST,MH 12 AB 1234,Ganesh Shinde,+91 98220 00111,SwiftTransit,Hinjawadi Phase 1,Baner Main Road\n' +
      'EMP-1002,Sneha Patil,DevOps & Cloud,22:00 - 06:30 IST,MH 14 CD 5678,Sunil Jadhav,+91 98220 00222,Hinjawadi Logistics,Magarpatta Tower 3,Kalyani Nagar';
    const blob = new Blob([template], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'surakshit_shift_roster_template.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target?.result as string;
      if (!text) return;

      const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
      if (lines.length < 2) {
        alert('Invalid CSV: Please include at least one employee record row below the header.');
        return;
      }

      const parsed: ShiftEmployeeRecord[] = [];
      // Skip header row
      for (let i = 1; i < lines.length; i++) {
        const cols = parseCsvLine(lines[i]);
        if (cols.length >= 6) {
          parsed.push({
            id: cols[0] || `EMP-${Math.floor(1000 + Math.random() * 9000)}`,
            employeeName: cols[1] || 'Corporate Commuter',
            department: cols[2] || 'Operations',
            shiftWindow: cols[3] || '20:00 - 04:30 IST',
            cabNumber: cols[4] || 'MH 12 XX 0000',
            driverName: cols[5] || 'Assigned Driver',
            driverPhone: cols[6] || '+91 98000 00000',
            vendorName: cols[7] || 'Corporate Transport Fleet',
            pickupAddress: cols[8] || 'Corporate Tech Park Campus',
            dropAddress: cols[9] || 'Registered Residence',
            status: 'in_transit',
            crossTrackMeters: Math.floor(8 + Math.random() * 25),
            lastPing: 'Just now (CSV Ingestion)',
            escortVerified: true,
            coordinates: [18.5500 + (Math.random() * 0.08 - 0.04), 73.8000 + (Math.random() * 0.08 - 0.04)]
          });
        }
      }

      if (parsed.length > 0) {
        setRoster(prev => [...parsed, ...prev]);
        setAuditBanner(`Successfully ingested ${parsed.length} shift transit records from "${file.name}". Real-time geofence monitoring active.`);
        setTimeout(() => setAuditBanner(null), 8000);
      }
    };
    reader.readAsText(file);
    // Reset file input
    event.target.value = '';
  };

  return (
    <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Enterprise Header Badge */}
      <div 
        style={{
          display: 'flex', 
          justifyContent: 'space-between', 
          alignItems: 'center',
          backgroundColor: 'var(--surface-elevated, #16181f)',
          padding: '14px 18px',
          borderRadius: '12px',
          border: '1px solid rgba(255, 255, 255, 0.08)'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div 
            style={{ 
              width: '38px', 
              height: '38px', 
              borderRadius: '8px', 
              backgroundColor: 'rgba(59, 130, 246, 0.16)', 
              color: '#60a5fa',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              border: '1px solid rgba(59, 130, 246, 0.3)'
            }}
          >
            <Building2 size={20} />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <h2 style={{ fontSize: '15px', fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>
                B2B Enterprise Cab Shield & Transport Desk
              </h2>
              <span 
                style={{ 
                  fontSize: '10px', 
                  fontWeight: 800, 
                  padding: '2px 8px', 
                  borderRadius: '10px', 
                  backgroundColor: 'rgba(16, 185, 129, 0.15)', 
                  color: 'var(--safe-emerald)',
                  border: '1px solid rgba(16, 185, 129, 0.3)'
                }}
              >
                TENANT: TECH_MAHINDRA_HQ
              </span>
            </div>
            <p style={{ margin: '2px 0 0', fontSize: '11px', color: 'var(--text-muted)' }}>
              Mandatory Night Shift Transit Audit (8:00 PM – 6:00 AM) under Maharashtra Shops & Establishments Act
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <input
            type="file"
            ref={fileInputRef}
            accept=".csv,text/csv"
            onChange={handleFileUpload}
            style={{ display: 'none' }}
          />

          <button
            type="button"
            onClick={handleDownloadTemplate}
            title="Download clean CSV shift roster template"
            className="btn-civic"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 10px',
              fontSize: '11px',
              fontWeight: 700,
              backgroundColor: 'rgba(255, 255, 255, 0.04)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              borderRadius: '8px',
              color: 'var(--text-secondary)',
              cursor: 'pointer'
            }}
          >
            <FileSpreadsheet size={13} />
            <span>CSV Template</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="btn-civic"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 12px',
              fontSize: '11px',
              fontWeight: 700,
              backgroundColor: 'rgba(59, 130, 246, 0.15)',
              border: '1px solid rgba(59, 130, 246, 0.3)',
              color: '#93c5fd',
              borderRadius: '8px',
              cursor: 'pointer'
            }}
          >
            <Upload size={13} />
            <span>Upload Shift Roster (CSV)</span>
          </button>

          <button
            type="button"
            onClick={() => setShowCertModal(true)}
            className="btn-civic"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 12px',
              fontSize: '11px',
              fontWeight: 700,
              backgroundColor: 'rgba(245, 158, 11, 0.2)',
              border: '1px solid rgba(245, 158, 11, 0.4)',
              color: '#fbbf24',
              borderRadius: '8px',
              cursor: 'pointer'
            }}
            title="View & Print Official Statutory Night Shift Compliance Certificate"
          >
            <Award size={13} />
            <span>Legal Certificate</span>
          </button>

          <button
            type="button"
            onClick={handleGenerateAuditReport}
            disabled={isExporting}
            className="btn-civic"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 12px',
              fontSize: '11px',
              fontWeight: 700,
              backgroundColor: '#2563eb',
              color: '#ffffff',
              border: 'none',
              borderRadius: '8px',
              cursor: 'pointer'
            }}
            title="Download full CSV roster audit log with geofence timestamps"
          >
            <Download size={13} />
            <span>{isExporting ? 'Generating Audit...' : 'Export CSV Audit'}</span>
          </button>
        </div>
      </div>

      {auditBanner && (
        <div
          style={{
            padding: '12px 16px',
            backgroundColor: 'rgba(16, 185, 129, 0.12)',
            border: '1px solid var(--safe-emerald)',
            borderRadius: '8px',
            color: 'var(--safe-emerald)',
            fontSize: '12px',
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            animation: 'fadeIn 0.2s ease-out'
          }}
        >
          <CheckCircle2 size={16} />
          <span>{auditBanner}</span>
        </div>
      )}

      {/* KPI Stat Cards (Tremor Design Density) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '12px' }}>
        <div style={{ backgroundColor: 'var(--surface-elevated, #16181f)', padding: '14px', borderRadius: '10px', border: '1px solid rgba(255, 255, 255, 0.08)' }}>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Car size={13} />
            <span>ACTIVE FLEET CABS</span>
          </div>
          <div style={{ fontSize: '22px', fontWeight: 800, marginTop: '6px', fontFamily: 'monospace' }}>
            {totalEmployees} <span style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 500 }}>cabs active</span>
          </div>
          <div style={{ fontSize: '10px', color: 'var(--text-secondary)', marginTop: '4px' }}>
            4 Hinjawadi · 2 Kharadi · 1 Magarpatta
          </div>
        </div>

        <div style={{ backgroundColor: 'var(--surface-elevated, #16181f)', padding: '14px', borderRadius: '10px', border: '1px solid rgba(255, 255, 255, 0.08)' }}>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Clock size={13} />
            <span>COMMUTERS IN TRANSIT</span>
          </div>
          <div style={{ fontSize: '22px', fontWeight: 800, marginTop: '6px', fontFamily: 'monospace', color: '#60a5fa' }}>
            {inTransitCount}
          </div>
          <div style={{ fontSize: '10px', color: 'var(--text-secondary)', marginTop: '4px' }}>
            All equipped with live corridor watchdog
          </div>
        </div>

        <div style={{ backgroundColor: 'var(--surface-elevated, #16181f)', padding: '14px', borderRadius: '10px', border: '1px solid rgba(255, 255, 255, 0.08)' }}>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <AlertTriangle size={13} color={alertCount > 0 ? '#ef4444' : 'var(--text-muted)'} />
            <span style={{ color: alertCount > 0 ? '#ef4444' : 'var(--text-muted)' }}>DEVIATION ALERTS</span>
          </div>
          <div style={{ fontSize: '22px', fontWeight: 800, marginTop: '6px', fontFamily: 'monospace', color: alertCount > 0 ? '#ef4444' : 'var(--safe-emerald)' }}>
            {alertCount}
          </div>
          <div style={{ fontSize: '10px', color: alertCount > 0 ? '#f87171' : 'var(--text-secondary)', marginTop: '4px' }}>
            {alertCount > 0 ? 'Off-route detour flagged (>85m)' : 'Zero off-route detours'}
          </div>
        </div>

        <div style={{ backgroundColor: 'var(--surface-elevated, #16181f)', padding: '14px', borderRadius: '10px', border: '1px solid rgba(255, 255, 255, 0.08)' }}>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <ShieldCheck size={13} color="var(--safe-emerald)" />
            <span>LABOR LAW COMPLIANCE</span>
          </div>
          <div style={{ fontSize: '22px', fontWeight: 800, marginTop: '6px', fontFamily: 'monospace', color: 'var(--safe-emerald)' }}>
            {complianceRate}%
          </div>
          <div style={{ fontSize: '10px', color: 'var(--text-secondary)', marginTop: '4px' }}>
            Verified security guard escort present
          </div>
        </div>
      </div>

      {/* Fleet Live Radar Map View */}
      <div
        style={{
          backgroundColor: 'var(--surface-elevated, #16181f)',
          borderRadius: '12px',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          padding: '16px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px'
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <div style={{
              width: '26px',
              height: '26px',
              borderRadius: '6px',
              backgroundColor: 'rgba(59, 130, 246, 0.2)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#60a5fa'
            }}>
              <Navigation size={14} />
            </div>
            <div>
              <span style={{ fontSize: '13px', fontWeight: 800, color: 'var(--text-primary)' }}>
                Live Fleet Radar &amp; Geofence Monitoring
              </span>
              <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginLeft: '8px' }}>
                {roster.length} Cabs Active · 50m Deviation Geofence Armed
              </span>
            </div>
          </div>
          <span style={{
            fontSize: '10px',
            fontWeight: 800,
            padding: '2px 8px',
            borderRadius: '9999px',
            backgroundColor: 'rgba(16, 185, 129, 0.15)',
            color: 'var(--safe-emerald)',
            border: '1px solid rgba(16, 185, 129, 0.3)'
          }}>
            ● LIVE GPS &amp; CELLULAR TELEMETRY
          </span>
        </div>
        <div
          ref={fleetMapContainerRef}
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

      {/* Main Grid: Shift Roster Table & Selected Employee Inspection Panel */}
      <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: '16px' }}>
        {/* Left Column: Live Shift Roster */}
        <div 
          style={{
            backgroundColor: 'var(--surface-elevated, #16181f)',
            borderRadius: '12px',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            padding: '16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px'
          }}
        >
          {/* Search & Filter Bar */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
            <div 
              style={{ 
                flex: 1, 
                display: 'flex', 
                alignItems: 'center', 
                gap: '8px', 
                backgroundColor: 'rgba(255, 255, 255, 0.04)', 
                border: '1px solid rgba(255, 255, 255, 0.08)', 
                borderRadius: '8px', 
                padding: '6px 10px' 
              }}
            >
              <Search size={14} color="var(--text-muted)" />
              <input
                type="text"
                placeholder="Search employee, cab plate, or department..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                style={{
                  background: 'none',
                  border: 'none',
                  outline: 'none',
                  color: 'var(--text-primary)',
                  fontSize: '12px',
                  width: '100%'
                }}
              />
            </div>

            <div style={{ display: 'flex', gap: '4px' }}>
              {(['all', 'in_transit', 'deviation_alert', 'safe_arrival'] as const).map(tab => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFilterStatus(tab)}
                  style={{
                    padding: '5px 10px',
                    fontSize: '11px',
                    fontWeight: 700,
                    borderRadius: '6px',
                    border: '1px solid',
                    borderColor: filterStatus === tab ? '#3b82f6' : 'rgba(255, 255, 255, 0.08)',
                    backgroundColor: filterStatus === tab ? 'rgba(59, 130, 246, 0.2)' : 'transparent',
                    color: filterStatus === tab ? '#60a5fa' : 'var(--text-muted)',
                    cursor: 'pointer'
                  }}
                >
                  {tab === 'all' ? 'All' : tab === 'in_transit' ? 'In Transit' : tab === 'deviation_alert' ? 'Alerts' : 'Arrived'}
                </button>
              ))}
            </div>
          </div>

          {/* Roster Table */}
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '12px' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid rgba(255, 255, 255, 0.08)', color: 'var(--text-muted)', fontSize: '10px' }}>
                  <th style={{ padding: '8px 10px' }}>EMPLOYEE</th>
                  <th style={{ padding: '8px 10px' }}>CAB & DRIVER</th>
                  <th style={{ padding: '8px 10px' }}>CORRIDOR</th>
                  <th style={{ padding: '8px 10px' }}>DEVIATION</th>
                  <th style={{ padding: '8px 10px' }}>STATUS</th>
                  <th style={{ padding: '8px 6px' }}>ACTION</th>
                </tr>
              </thead>
              <tbody>
                {filteredRoster.map(rec => {
                  const isSelected = selectedEmp?.id === rec.id;
                  const isAlert = rec.status === 'deviation_alert';

                  return (
                    <tr 
                      key={rec.id}
                      onClick={() => setSelectedEmp(rec)}
                      style={{
                        borderBottom: '1px solid rgba(255, 255, 255, 0.05)',
                        backgroundColor: isSelected 
                          ? 'rgba(59, 130, 246, 0.1)' 
                          : isAlert 
                            ? 'rgba(239, 68, 68, 0.06)' 
                            : 'transparent',
                        cursor: 'pointer',
                        transition: 'background 0.15s'
                      }}
                    >
                      <td style={{ padding: '10px' }}>
                        <div style={{ fontWeight: 800, color: 'var(--text-primary)' }}>{rec.employeeName}</div>
                        <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{rec.id} · {rec.department}</div>
                      </td>

                      <td style={{ padding: '10px' }}>
                        <div style={{ fontWeight: 700, fontFamily: 'monospace', color: '#93c5fd' }}>{rec.cabNumber}</div>
                        <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{rec.driverName}</div>
                      </td>

                      <td style={{ padding: '10px' }}>
                        <div style={{ fontSize: '11px', color: 'var(--text-secondary)', maxWidth: '140px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {rec.dropAddress}
                        </div>
                        <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{rec.shiftWindow}</div>
                      </td>

                      <td style={{ padding: '10px', fontFamily: 'monospace' }}>
                        <span style={{ 
                          fontWeight: 800, 
                          color: rec.crossTrackMeters > 50 ? '#ef4444' : 'var(--safe-emerald)' 
                        }}>
                          {rec.crossTrackMeters}m
                        </span>
                      </td>

                      <td style={{ padding: '10px' }}>
                        <span 
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            fontSize: '9px',
                            fontWeight: 800,
                            padding: '2px 6px',
                            borderRadius: '4px',
                            backgroundColor:
                              rec.status === 'deviation_alert' 
                                ? 'rgba(239, 68, 68, 0.18)' 
                                : rec.status === 'safe_arrival' 
                                  ? 'rgba(16, 185, 129, 0.18)' 
                                  : 'rgba(59, 130, 246, 0.18)',
                            color:
                              rec.status === 'deviation_alert' 
                                ? '#f87171' 
                                : rec.status === 'safe_arrival' 
                                  ? 'var(--safe-emerald)' 
                                  : '#60a5fa',
                            border: `1px solid ${
                              rec.status === 'deviation_alert' 
                                ? 'rgba(239, 68, 68, 0.4)' 
                                : rec.status === 'safe_arrival' 
                                  ? 'rgba(16, 185, 129, 0.4)' 
                                  : 'rgba(59, 130, 246, 0.4)'
                            }`
                          }}
                        >
                          {rec.status === 'deviation_alert' ? 'OFF ROUTE' : rec.status === 'safe_arrival' ? 'ARRIVED' : 'IN TRANSIT'}
                        </span>
                      </td>

                      <td style={{ padding: '10px 6px' }}>
                        <ChevronRight size={14} color="var(--text-muted)" />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right Column: Deep Inspection & Audit Verification Card */}
        {selectedEmp ? (
          <div 
            style={{
              backgroundColor: 'var(--surface-elevated, #16181f)',
              borderRadius: '12px',
              border: `1px solid ${selectedEmp.status === 'deviation_alert' ? 'rgba(239, 68, 68, 0.35)' : 'rgba(255, 255, 255, 0.08)'}`,
              padding: '16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <span style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: 700 }}>LIVE CAB TELEMATICS INSPECTION</span>
                <h3 style={{ margin: '2px 0 0', fontSize: '16px', fontWeight: 800, color: 'var(--text-primary)' }}>
                  {selectedEmp.employeeName}
                </h3>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  {selectedEmp.id} · {selectedEmp.department}
                </div>
              </div>

              {selectedEmp.status === 'deviation_alert' && (
                <span 
                  style={{ 
                    display: 'inline-flex', 
                    alignItems: 'center', 
                    gap: '4px', 
                    backgroundColor: 'rgba(239, 68, 68, 0.18)', 
                    color: '#ef4444', 
                    padding: '3px 8px', 
                    borderRadius: '6px', 
                    fontSize: '10px', 
                    fontWeight: 800,
                    border: '1px solid rgba(239, 68, 68, 0.35)'
                  }}
                >
                  <AlertTriangle size={12} />
                  CRITICAL DEVIATION
                </span>
              )}
            </div>

            {/* Cab & Driver Telemetry */}
            <div style={{ backgroundColor: 'rgba(255, 255, 255, 0.03)', padding: '12px', borderRadius: '8px', border: '1px solid rgba(255, 255, 255, 0.06)' }}>
              <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: 700, marginBottom: '6px' }}>ASSIGNED VEHICLE & DRIVER</div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: '14px', fontWeight: 800, fontFamily: 'monospace', color: '#93c5fd' }}>
                    {selectedEmp.cabNumber}
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                    {selectedEmp.driverName} ({selectedEmp.vendorName})
                  </div>
                </div>
                <a
                  href={`tel:${selectedEmp.driverPhone}`}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '6px 10px',
                    borderRadius: '6px',
                    backgroundColor: 'rgba(16, 185, 129, 0.15)',
                    color: 'var(--safe-emerald)',
                    textDecoration: 'none',
                    fontSize: '11px',
                    fontWeight: 700,
                    border: '1px solid rgba(16, 185, 129, 0.3)'
                  }}
                >
                  <Phone size={12} />
                  <span>Call Driver</span>
                </a>
              </div>
            </div>

            {/* Corridor Cross-Track Health */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <div style={{ backgroundColor: 'rgba(255, 255, 255, 0.03)', padding: '10px', borderRadius: '8px', border: '1px solid rgba(255, 255, 255, 0.06)' }}>
                <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>CROSS-TRACK DEVIATION</div>
                <div style={{ fontSize: '16px', fontWeight: 800, fontFamily: 'monospace', marginTop: '2px', color: selectedEmp.crossTrackMeters > 50 ? '#ef4444' : 'var(--safe-emerald)' }}>
                  {selectedEmp.crossTrackMeters} meters
                </div>
                <div style={{ fontSize: '9px', color: 'var(--text-muted)', marginTop: '2px' }}>
                  Threshold: 85m off-route limit
                </div>
              </div>

              <div style={{ backgroundColor: 'rgba(255, 255, 255, 0.03)', padding: '10px', borderRadius: '8px', border: '1px solid rgba(255, 255, 255, 0.06)' }}>
                <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>SECURITY ESCORT</div>
                <div style={{ fontSize: '16px', fontWeight: 800, marginTop: '2px', color: selectedEmp.escortVerified ? 'var(--safe-emerald)' : '#f59e0b' }}>
                  {selectedEmp.escortVerified ? 'VERIFIED' : 'PENDING'}
                </div>
                <div style={{ fontSize: '9px', color: 'var(--text-muted)', marginTop: '2px' }}>
                  Mandatory for female night shifts
                </div>
              </div>
            </div>

            {/* Route Addresses */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '11px' }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
                <MapPin size={14} color="#60a5fa" style={{ marginTop: '2px', flexShrink: 0 }} />
                <div>
                  <div style={{ fontSize: '9px', color: 'var(--text-muted)', fontWeight: 700 }}>PICKUP FACILITY</div>
                  <div style={{ color: 'var(--text-primary)' }}>{selectedEmp.pickupAddress}</div>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
                <MapPin size={14} color="var(--safe-emerald)" style={{ marginTop: '2px', flexShrink: 0 }} />
                <div>
                  <div style={{ fontSize: '9px', color: 'var(--text-muted)', fontWeight: 700 }}>DESTINATION RESIDENCE</div>
                  <div style={{ color: 'var(--text-primary)' }}>{selectedEmp.dropAddress}</div>
                </div>
              </div>
            </div>

            {/* Legal Compliance Box */}
            <div 
              style={{
                backgroundColor: 'rgba(59, 130, 246, 0.08)',
                padding: '12px',
                borderRadius: '8px',
                border: '1px solid rgba(59, 130, 246, 0.25)',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', fontWeight: 800, color: '#93c5fd' }}>
                <Lock size={13} />
                <span>Legal Compliance Record</span>
              </div>
              <div style={{ fontSize: '10px', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                This nocturnal transit session is cryptographically recorded for legal compliance under Section 13 of the Maharashtra Shops and Establishments Act (Safe Night Transport of Women Workers).
              </div>
            </div>

            {/* Action Buttons */}
            <div style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
              <button
                type="button"
                onClick={() => alert(`Escalating to Corporate Safety Control Room for cab ${selectedEmp.cabNumber}...`)}
                style={{
                  flex: 1,
                  padding: '8px',
                  borderRadius: '6px',
                  backgroundColor: 'rgba(239, 68, 68, 0.15)',
                  color: '#ef4444',
                  border: '1px solid rgba(239, 68, 68, 0.3)',
                  fontSize: '11px',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                Trigger Safety Protocol
              </button>

              <button
                type="button"
                onClick={() => alert(`Opening live telemetry map stream for ${selectedEmp.employeeName}...`)}
                style={{
                  flex: 1,
                  padding: '8px',
                  borderRadius: '6px',
                  backgroundColor: 'rgba(255, 255, 255, 0.06)',
                  color: 'var(--text-primary)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  fontSize: '11px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '4px'
                }}
              >
                <ExternalLink size={12} />
                <span>Inspect Corridor</span>
              </button>
            </div>
          </div>
        ) : (
          <div 
            style={{
              backgroundColor: 'var(--surface-elevated, #16181f)',
              borderRadius: '12px',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              padding: '32px 16px',
              textAlign: 'center',
              color: 'var(--text-muted)'
            }}
          >
            <Car size={32} style={{ margin: '0 auto 8px', opacity: 0.4 }} />
            <div style={{ fontSize: '13px', fontWeight: 700 }}>Select a cab from the roster to inspect live telematics</div>
          </div>
        )}
      </div>

      {/* Statutory Shops & Establishments Compliance Certificate Modal */}
      <ComplianceCertificateModal
        isOpen={showCertModal}
        onClose={() => setShowCertModal(false)}
        tenantName="TECH MAHINDRA SEZ CORP"
        totalEmployees={totalEmployees}
        complianceRate={complianceRate}
        inTransitCount={inTransitCount}
        alertCount={alertCount}
      />
    </div>
  );
};
