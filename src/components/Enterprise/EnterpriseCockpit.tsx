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
  ExternalLink,
  Lock,
  FileSpreadsheet,
  Navigation,
  Award,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { ComplianceCertificateModal } from './ComplianceCertificateModal';

export interface ShiftEmployeeRecord {
  id: string;
  employeeName: string;
  department: string;
  shiftWindow: string;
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

const STORAGE_ROSTER_KEY = 'lantern_enterprise_roster_v1';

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
  return result.map((c) => c.replace(/^["']|["']$/g, '').trim());
}

const INITIAL_ROSTER: ShiftEmployeeRecord[] = [
  {
    id: 'EMP-9021',
    employeeName: 'Ananya Sharma (sample)',
    department: 'Cloud Ops',
    shiftWindow: '21:00 - 05:30 IST',
    cabNumber: 'MH 12 QX 4492',
    driverName: 'Ramesh Pawar',
    driverPhone: '',
    vendorName: 'Sample Fleet A',
    pickupAddress: 'Hinjawadi Phase 3, Pune',
    dropAddress: 'Kothrud, Pune',
    status: 'in_transit',
    crossTrackMeters: 14,
    lastPing: 'Sample entry',
    escortVerified: true,
    coordinates: [18.5912, 73.7389],
  },
  {
    id: 'EMP-9044',
    employeeName: 'Priya Iyer (sample)',
    department: 'Operations',
    shiftWindow: '22:00 - 06:30 IST',
    cabNumber: 'MH 14 TR 7810',
    driverName: 'Sanjay Ghorpade',
    driverPhone: '',
    vendorName: 'Sample Fleet B',
    pickupAddress: 'Magarpatta, Pune',
    dropAddress: 'Viman Nagar, Pune',
    status: 'in_transit',
    crossTrackMeters: 22,
    lastPing: 'Sample entry',
    escortVerified: true,
    coordinates: [18.5185, 73.842],
  },
  {
    id: 'EMP-9108',
    employeeName: 'Meera Deshmukh (sample)',
    department: 'Security Ops',
    shiftWindow: '20:30 - 05:00 IST',
    cabNumber: 'MH 12 JK 3110',
    driverName: 'Vikas Jadhav',
    driverPhone: '',
    vendorName: 'Sample Fleet C',
    pickupAddress: 'Kharadi, Pune',
    dropAddress: 'Baner, Pune',
    status: 'deviation_alert',
    crossTrackMeters: 94,
    lastPing: 'Sample entry',
    escortVerified: false,
    coordinates: [18.555, 73.7925],
  },
  {
    id: 'EMP-8991',
    employeeName: 'Tanvi Kulkarni (sample)',
    department: 'Support',
    shiftWindow: '19:00 - 03:30 IST',
    cabNumber: 'MH 12 AB 9988',
    driverName: 'Mahesh Gaikwad',
    driverPhone: '',
    vendorName: 'Sample Fleet A',
    pickupAddress: 'SB Road, Pune',
    dropAddress: 'Aundh, Pune',
    status: 'safe_arrival',
    crossTrackMeters: 6,
    lastPing: 'Sample entry',
    escortVerified: true,
    coordinates: [18.5365, 73.8315],
  },
];

function loadRoster(): ShiftEmployeeRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_ROSTER_KEY);
    if (!raw) return INITIAL_ROSTER;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : INITIAL_ROSTER;
  } catch {
    return INITIAL_ROSTER;
  }
}

export const EnterpriseCockpit: React.FC = () => {
  const [roster, setRoster] = useState<ShiftEmployeeRecord[]>(() =>
    typeof window !== 'undefined' ? loadRoster() : INITIAL_ROSTER
  );
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedId, setSelectedId] = useState<string | null>(() => roster[2]?.id ?? roster[0]?.id ?? null);
  const [auditBanner, setAuditBanner] = useState<string | null>(null);
  const [showCertModal, setShowCertModal] = useState<boolean>(false);
  const [showAddForm, setShowAddForm] = useState<boolean>(false);

  const [newName, setNewName] = useState('');
  const [newDept, setNewDept] = useState('');
  const [newCab, setNewCab] = useState('');
  const [newDriver, setNewDriver] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newPickup, setNewPickup] = useState('');
  const [newDrop, setNewDrop] = useState('');
  const [newShift, setNewShift] = useState('21:00 - 05:30 IST');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const fleetMapContainerRef = useRef<HTMLDivElement>(null);
  const fleetMapInstanceRef = useRef<L.Map | null>(null);
  const fleetMarkersGroupRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_ROSTER_KEY, JSON.stringify(roster));
    } catch {
      // Keep working in memory if storage is unavailable.
    }
  }, [roster]);

  const selectedEmp = useMemo(
    () => roster.find((r) => r.id === selectedId) ?? null,
    [roster, selectedId]
  );

  useEffect(() => {
    if (!fleetMapContainerRef.current || fleetMapInstanceRef.current) return;
    const map = L.map(fleetMapContainerRef.current, {
      center: [18.55, 73.81],
      zoom: 12,
      zoomControl: false,
      attributionControl: true,
    });
    const baseTiles = getBaseTileConfig();
    L.tileLayer(baseTiles.url, {
      attribution: baseTiles.attribution,
      maxZoom: baseTiles.maxZoom,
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
    roster.forEach((emp) => {
      if (!emp.coordinates) return;
      bounds.push(emp.coordinates);
      const isAlert = emp.status === 'deviation_alert';
      const isArrived = emp.status === 'safe_arrival';
      const color = isAlert ? '#ef4444' : isArrived ? '#10b981' : '#3b82f6';
      group.addLayer(
        L.circle(emp.coordinates, {
          radius: isAlert ? 90 : 50,
          color,
          weight: 1.5,
          fillColor: color,
          fillOpacity: isAlert ? 0.22 : 0.12,
          dashArray: isAlert ? '4, 4' : undefined,
        })
      );
      const marker = L.circleMarker(emp.coordinates, {
        radius: 7,
        color: '#ffffff',
        weight: 2,
        fillColor: color,
        fillOpacity: 1,
      });
      marker.on('click', () => setSelectedId(emp.id));
      marker.bindTooltip(`${emp.cabNumber} · ${emp.employeeName} (${emp.status.replace(/_/g, ' ')})`, { sticky: true });
      group.addLayer(marker);
    });
    if (bounds.length > 0) {
      map.fitBounds(L.latLngBounds(bounds), { padding: [24, 24], maxZoom: 14 });
    }
  }, [roster]);

  useEffect(() => {
    if (selectedEmp?.coordinates && fleetMapInstanceRef.current) {
      fleetMapInstanceRef.current.flyTo(selectedEmp.coordinates, 14, { animate: true, duration: 0.6 });
    }
  }, [selectedEmp?.id]);

  const filteredRoster = useMemo(() => {
    const q = searchQuery.toLowerCase();
    return roster.filter((rec) => {
      const matchesFilter = filterStatus === 'all' || rec.status === filterStatus;
      const matchesSearch =
        !q ||
        rec.employeeName.toLowerCase().includes(q) ||
        rec.cabNumber.toLowerCase().includes(q) ||
        rec.department.toLowerCase().includes(q) ||
        rec.id.toLowerCase().includes(q);
      return matchesFilter && matchesSearch;
    });
  }, [roster, filterStatus, searchQuery]);

  const totalEmployees = roster.length;
  const inTransitCount = roster.filter((r) => r.status === 'in_transit').length;
  const alertCount = roster.filter((r) => r.status === 'deviation_alert').length;
  const arrivedCount = roster.filter((r) => r.status === 'safe_arrival').length;
  const complianceRate = totalEmployees > 0 ? Math.round(((totalEmployees - alertCount) / totalEmployees) * 100) : 100;

  const flashBanner = (msg: string) => {
    setAuditBanner(msg);
    setTimeout(() => setAuditBanner(null), 6000);
  };

  const handleExportCsv = () => {
    const csvHeader =
      'Employee ID,Employee Name,Department,Shift Window,Cab Plate,Driver Name,Driver Phone,Vendor,Pickup Address,Drop Address,Status,CrossTrack Meters,Escort Verified,Export Timestamp\n';
    const csvRows = roster
      .map(
        (r) =>
          `"${r.id}","${r.employeeName}","${r.department}","${r.shiftWindow}","${r.cabNumber}","${r.driverName}","${r.driverPhone}","${r.vendorName}","${r.pickupAddress}","${r.dropAddress}","${r.status}",${r.crossTrackMeters},${r.escortVerified ? 'YES' : 'NO'},"${new Date().toISOString()}"`
      )
      .join('\n');
    const url = URL.createObjectURL(new Blob([csvHeader + csvRows], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `lantern-shift-roster-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    flashBanner(`Exported ${roster.length} roster rows to CSV (local data export, not a legal certificate).`);
  };

  const handleDownloadTemplate = () => {
    const template =
      'Employee ID,Employee Name,Department,Shift Window,Cab Number,Driver Name,Driver Phone,Vendor Name,Pickup Address,Drop Address\n' +
      'EMP-1001,Kavita Nair,Data Engineering,21:00 - 05:30 IST,MH 12 AB 1234,Ganesh Shinde,,Fleet Vendor,Hinjawadi Phase 1,Baner Main Road\n' +
      'EMP-1002,Sneha Patil,Cloud Ops,22:00 - 06:30 IST,MH 14 CD 5678,Sunil Jadhav,,Fleet Vendor,Magarpatta,Kalyani Nagar';
    const url = URL.createObjectURL(new Blob([template], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'lantern_shift_roster_template.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target?.result as string;
      if (!text) return;
      const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
      if (lines.length < 2) {
        flashBanner('CSV needs a header row and at least one data row.');
        return;
      }
      const parsed: ShiftEmployeeRecord[] = [];
      for (let i = 1; i < lines.length; i++) {
        const cols = parseCsvLine(lines[i]);
        if (cols.length >= 6) {
          parsed.push({
            id: cols[0] || `EMP-${Date.now()}-${i}`,
            employeeName: cols[1] || 'Employee',
            department: cols[2] || 'Operations',
            shiftWindow: cols[3] || '20:00 - 04:30 IST',
            cabNumber: cols[4] || 'Unassigned',
            driverName: cols[5] || 'Unassigned',
            driverPhone: cols[6] || '',
            vendorName: cols[7] || 'External Vendor',
            pickupAddress: cols[8] || 'Pickup TBD',
            dropAddress: cols[9] || 'Drop TBD',
            status: 'in_transit',
            crossTrackMeters: 0,
            lastPing: 'Imported from CSV (no live GPS)',
            escortVerified: false,
          });
        }
      }
      if (parsed.length > 0) {
        setRoster((prev) => [...parsed, ...prev]);
        setSelectedId(parsed[0].id);
        flashBanner(`Loaded ${parsed.length} rows from "${file.name}" into browser storage (no live GPS connected).`);
      }
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  const handleAddTrip = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newCab.trim()) return;
    const record: ShiftEmployeeRecord = {
      id: `EMP-${String(Date.now()).slice(-4)}`,
      employeeName: newName.trim(),
      department: newDept.trim() || 'Operations',
      shiftWindow: newShift.trim() || '21:00 - 05:30 IST',
      cabNumber: newCab.trim(),
      driverName: newDriver.trim() || 'Unassigned',
      driverPhone: newPhone.trim(),
      vendorName: 'Manual Entry',
      pickupAddress: newPickup.trim() || 'Pickup TBD',
      dropAddress: newDrop.trim() || 'Drop TBD',
      status: 'in_transit',
      crossTrackMeters: 0,
      lastPing: 'Added manually',
      escortVerified: false,
    };
    setRoster((prev) => [record, ...prev]);
    setSelectedId(record.id);
    setNewName('');
    setNewDept('');
    setNewCab('');
    setNewDriver('');
    setNewPhone('');
    setNewPickup('');
    setNewDrop('');
    setShowAddForm(false);
    flashBanner(`Added ${record.employeeName} (${record.cabNumber}) to local roster.`);
  };

  const updateRecord = (id: string, patch: Partial<ShiftEmployeeRecord>) => {
    setRoster((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch, lastPing: `Updated ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` } : r)));
  };

  const removeRecord = (id: string) => {
    setRoster((prev) => prev.filter((r) => r.id !== id));
    if (selectedId === id) setSelectedId(null);
  };

  const resetSample = () => {
    setRoster(INITIAL_ROSTER);
    setSelectedId(INITIAL_ROSTER[2].id);
    setFilterStatus('all');
    flashBanner('Sample roster restored.');
  };

  const inputStyle: React.CSSProperties = {
    width: '100%',
    boxSizing: 'border-box',
    padding: '7px 10px',
    borderRadius: '6px',
    border: '1px solid var(--border-subtle)',
    backgroundColor: 'var(--surface-card)',
    color: 'var(--text-primary)',
    fontSize: '12px',
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }} data-testid="enterprise-cockpit">
      {/* Header */}
      <div
        style={{
          backgroundColor: 'rgba(59, 130, 246, 0.08)',
          padding: '12px',
          borderRadius: '10px',
          border: '1px solid rgba(59, 130, 246, 0.25)',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
            <Building2 size={18} color="#60a5fa" style={{ flexShrink: 0 }} aria-hidden="true" />
            <div style={{ minWidth: 0 }}>
              <h2 style={{ fontSize: '14px', fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>
                Enterprise Transport Desk
              </h2>
              <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                Local Workspace · saved in this browser (no live GPS feed)
              </div>
            </div>
          </div>
          <span
            style={{
              fontSize: '9px',
              fontWeight: 800,
              padding: '2px 8px',
              borderRadius: '999px',
              backgroundColor: 'rgba(245, 158, 11, 0.16)',
              color: '#fde68a',
              border: '1px solid rgba(245, 158, 11, 0.35)',
            }}
          >
            LOCAL DEMO
          </span>
        </div>

        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          <input type="file" ref={fileInputRef} accept=".csv,text/csv" onChange={handleFileUpload} style={{ display: 'none' }} />
          <button type="button" onClick={() => setShowAddForm((v) => !v)} className="btn-civic btn-primary-amber" style={{ padding: '6px 10px', fontSize: '11px', fontWeight: 700 }}>
            <Plus size={12} aria-hidden="true" /> {showAddForm ? 'Cancel' : 'Add Trip'}
          </button>
          <button type="button" onClick={() => fileInputRef.current?.click()} className="btn-civic" style={{ padding: '6px 10px', fontSize: '11px' }}>
            <Upload size={12} aria-hidden="true" /> Import CSV
          </button>
          <button type="button" onClick={handleDownloadTemplate} className="btn-civic" style={{ padding: '6px 10px', fontSize: '11px' }}>
            <FileSpreadsheet size={12} aria-hidden="true" /> Template
          </button>
          <button type="button" onClick={handleExportCsv} className="btn-civic" style={{ padding: '6px 10px', fontSize: '11px' }}>
            <Download size={12} aria-hidden="true" /> Export
          </button>
          <button type="button" onClick={() => setShowCertModal(true)} className="btn-civic" style={{ padding: '6px 10px', fontSize: '11px' }}>
            <Award size={12} aria-hidden="true" /> Summary
          </button>
          <button type="button" onClick={resetSample} className="btn-civic" style={{ padding: '6px 8px', fontSize: '11px' }} title="Reset sample roster">
            <RotateCcw size={12} aria-hidden="true" />
          </button>
        </div>
      </div>

      {auditBanner && (
        <div
          role="status"
          style={{
            padding: '8px 12px',
            backgroundColor: 'rgba(16, 185, 129, 0.12)',
            border: '1px solid rgba(16, 185, 129, 0.35)',
            borderRadius: '8px',
            color: 'var(--safe-emerald)',
            fontSize: '11px',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
          }}
        >
          <CheckCircle2 size={14} style={{ flexShrink: 0 }} aria-hidden="true" />
          <span>{auditBanner}</span>
        </div>
      )}

      {showAddForm && (
        <form
          onSubmit={handleAddTrip}
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            padding: '12px',
            borderRadius: '10px',
            backgroundColor: 'var(--surface-elevated)',
            border: '1px solid var(--border-subtle)',
          }}
        >
          <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-primary)' }}>New Shift Trip</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
            <input required aria-label="Employee name" placeholder="Employee name *" value={newName} onChange={(e) => setNewName(e.target.value)} style={inputStyle} />
            <input aria-label="Department" placeholder="Department" value={newDept} onChange={(e) => setNewDept(e.target.value)} style={inputStyle} />
            <input required aria-label="Cab plate" placeholder="Cab plate *" value={newCab} onChange={(e) => setNewCab(e.target.value)} style={inputStyle} />
            <input aria-label="Driver name" placeholder="Driver name" value={newDriver} onChange={(e) => setNewDriver(e.target.value)} style={inputStyle} />
            <input aria-label="Driver phone" placeholder="Driver phone" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} style={inputStyle} />
            <input aria-label="Shift window" placeholder="Shift window" value={newShift} onChange={(e) => setNewShift(e.target.value)} style={inputStyle} />
            <input aria-label="Pickup address" placeholder="Pickup location" value={newPickup} onChange={(e) => setNewPickup(e.target.value)} style={inputStyle} />
            <input aria-label="Drop address" placeholder="Drop location" value={newDrop} onChange={(e) => setNewDrop(e.target.value)} style={inputStyle} />
          </div>
          <button type="submit" className="btn-civic btn-primary-amber" style={{ alignSelf: 'flex-start', padding: '7px 14px', fontSize: '11px', fontWeight: 700 }}>
            Save Trip Locally
          </button>
        </form>
      )}

      {/* KPI Grid (2x2 fits cleanly in sidebar and mobile) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px' }}>
        <div style={{ backgroundColor: 'var(--surface-card)', padding: '10px', borderRadius: '8px', border: '1px solid var(--border-subtle)' }}>
          <div style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <Car size={12} aria-hidden="true" /> ROSTER TRIPS
          </div>
          <div className="mono-num" style={{ fontSize: '18px', fontWeight: 800, marginTop: '2px' }}>{totalEmployees}</div>
          <div style={{ fontSize: '10px', color: 'var(--text-secondary)' }}>{arrivedCount} arrived</div>
        </div>
        <div style={{ backgroundColor: 'var(--surface-card)', padding: '10px', borderRadius: '8px', border: '1px solid var(--border-subtle)' }}>
          <div style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <Clock size={12} aria-hidden="true" /> IN TRANSIT
          </div>
          <div className="mono-num" style={{ fontSize: '18px', fontWeight: 800, marginTop: '2px', color: '#60a5fa' }}>{inTransitCount}</div>
          <div style={{ fontSize: '10px', color: 'var(--text-secondary)' }}>Manual status</div>
        </div>
        <div style={{ backgroundColor: 'var(--surface-card)', padding: '10px', borderRadius: '8px', border: '1px solid var(--border-subtle)' }}>
          <div style={{ fontSize: '10px', color: alertCount > 0 ? '#f87171' : 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <AlertTriangle size={12} aria-hidden="true" /> FLAGGED
          </div>
          <div className="mono-num" style={{ fontSize: '18px', fontWeight: 800, marginTop: '2px', color: alertCount > 0 ? '#ef4444' : 'var(--safe-emerald)' }}>{alertCount}</div>
          <div style={{ fontSize: '10px', color: 'var(--text-secondary)' }}>Open deviation flags</div>
        </div>
        <div style={{ backgroundColor: 'var(--surface-card)', padding: '10px', borderRadius: '8px', border: '1px solid var(--border-subtle)' }}>
          <div style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <ShieldCheck size={12} color="var(--safe-emerald)" aria-hidden="true" /> NO OPEN FLAG
          </div>
          <div className="mono-num" style={{ fontSize: '18px', fontWeight: 800, marginTop: '2px', color: 'var(--safe-emerald)' }}>{complianceRate}%</div>
          <div style={{ fontSize: '10px', color: 'var(--text-secondary)' }}>Of roster entries</div>
        </div>
      </div>

      {/* Reference Pin Map */}
      <div
        style={{
          backgroundColor: 'var(--surface-card)',
          borderRadius: '10px',
          border: '1px solid var(--border-subtle)',
          padding: '10px',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', fontWeight: 700, color: 'var(--text-primary)' }}>
          <Navigation size={13} color="#60a5fa" aria-hidden="true" />
          <span>Roster Pin Map (static / sample coordinates)</span>
        </div>
        <div
          ref={fleetMapContainerRef}
          style={{ width: '100%', height: '170px', borderRadius: '8px', overflow: 'hidden', border: '1px solid var(--border-subtle)' }}
        />
      </div>

      {/* Search & Filter */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            backgroundColor: 'var(--surface-card)',
            border: '1px solid var(--border-subtle)',
            borderRadius: '8px',
            padding: '7px 10px',
          }}
        >
          <Search size={14} color="var(--text-muted)" aria-hidden="true" />
          <input
            type="text"
            aria-label="Search roster"
            placeholder="Search employee, cab plate, or dept..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ background: 'none', border: 'none', color: 'var(--text-primary)', fontSize: '12px', width: '100%', minWidth: 0 }}
          />
        </div>
        <div role="group" aria-label="Filter roster status" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '4px' }}>
          {(['all', 'in_transit', 'deviation_alert', 'safe_arrival'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              aria-pressed={filterStatus === tab}
              onClick={() => setFilterStatus(tab)}
              style={{
                padding: '6px 4px',
                fontSize: '10px',
                fontWeight: 700,
                borderRadius: '6px',
                border: `1px solid ${filterStatus === tab ? '#3b82f6' : 'var(--border-subtle)'}`,
                backgroundColor: filterStatus === tab ? 'rgba(59, 130, 246, 0.2)' : 'transparent',
                color: filterStatus === tab ? '#93c5fd' : 'var(--text-muted)',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              {tab === 'all' ? 'All' : tab === 'in_transit' ? 'Active' : tab === 'deviation_alert' ? 'Flagged' : 'Arrived'}
            </button>
          ))}
        </div>
      </div>

      {/* Roster Cards (fits sidebar/mobile cleanly without cramped tables) */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        {filteredRoster.length === 0 ? (
          <div style={{ padding: '16px', textAlign: 'center', fontSize: '12px', color: 'var(--text-muted)', border: '1px dashed var(--border-subtle)', borderRadius: '8px' }}>
            No matching roster entries.
          </div>
        ) : (
          filteredRoster.map((rec) => {
            const isSelected = selectedId === rec.id;
            const statusColor =
              rec.status === 'deviation_alert' ? '#f87171' : rec.status === 'safe_arrival' ? 'var(--safe-emerald)' : '#60a5fa';
            return (
              <button
                key={rec.id}
                type="button"
                onClick={() => setSelectedId(rec.id)}
                aria-pressed={isSelected}
                style={{
                  width: '100%',
                  textAlign: 'left',
                  padding: '10px',
                  borderRadius: '8px',
                  cursor: 'pointer',
                  backgroundColor: isSelected ? 'rgba(59, 130, 246, 0.12)' : 'var(--surface-card)',
                  border: `1px solid ${isSelected ? '#3b82f6' : rec.status === 'deviation_alert' ? 'rgba(239, 68, 68, 0.4)' : 'var(--border-subtle)'}`,
                  color: 'var(--text-primary)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '12px', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {rec.employeeName}
                  </div>
                  <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>
                    <span className="mono-num" style={{ color: '#93c5fd' }}>{rec.cabNumber}</span> · {rec.driverName}
                  </div>
                </div>
                <span style={{ fontSize: '9px', fontWeight: 800, color: statusColor, padding: '2px 6px', borderRadius: '4px', backgroundColor: 'rgba(255,255,255,0.05)', flexShrink: 0 }}>
                  {rec.status === 'deviation_alert' ? 'FLAGGED' : rec.status === 'safe_arrival' ? 'ARRIVED' : 'IN TRANSIT'}
                </span>
              </button>
            );
          })
        )}
      </div>

      {/* Selected Trip Inspector & Working Actions */}
      {selectedEmp && (
        <div
          style={{
            backgroundColor: 'var(--surface-card)',
            borderRadius: '10px',
            border: `1px solid ${selectedEmp.status === 'deviation_alert' ? 'rgba(239, 68, 68, 0.4)' : 'var(--border-subtle)'}`,
            padding: '12px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: 700 }}>SELECTED TRIP</div>
              <div style={{ fontSize: '14px', fontWeight: 800, color: 'var(--text-primary)' }}>{selectedEmp.employeeName}</div>
              <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                {selectedEmp.id} · {selectedEmp.department} · {selectedEmp.shiftWindow}
              </div>
            </div>
            <button
              type="button"
              onClick={() => removeRecord(selectedEmp.id)}
              aria-label="Remove trip"
              title="Remove trip from local roster"
              className="btn-civic"
              style={{ padding: '5px 7px', color: '#f87171', borderColor: 'rgba(239, 68, 68, 0.3)' }}
            >
              <Trash2 size={12} aria-hidden="true" />
            </button>
          </div>

          <div style={{ fontSize: '11px', display: 'flex', flexDirection: 'column', gap: '4px', color: 'var(--text-secondary)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <MapPin size={12} color="#60a5fa" style={{ flexShrink: 0 }} aria-hidden="true" />
              <span>{selectedEmp.pickupAddress} → {selectedEmp.dropAddress}</span>
            </div>
            <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
              {selectedEmp.cabNumber} · {selectedEmp.driverName} · {selectedEmp.vendorName} · {selectedEmp.lastPing}
            </div>
          </div>

          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {selectedEmp.status !== 'safe_arrival' && (
              <button
                type="button"
                onClick={() => updateRecord(selectedEmp.id, { status: 'safe_arrival', crossTrackMeters: 0 })}
                className="btn-civic"
                style={{ fontSize: '10px', padding: '6px 9px', color: 'var(--safe-emerald)', borderColor: 'rgba(16, 185, 129, 0.4)' }}
              >
                Mark Arrived
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                updateRecord(selectedEmp.id, {
                  status: selectedEmp.status === 'deviation_alert' ? 'in_transit' : 'deviation_alert',
                })
              }
              className="btn-civic"
              style={{ fontSize: '10px', padding: '6px 9px', color: selectedEmp.status === 'deviation_alert' ? '#60a5fa' : '#f87171', borderColor: selectedEmp.status === 'deviation_alert' ? 'rgba(59, 130, 246, 0.4)' : 'rgba(239, 68, 68, 0.4)' }}
            >
              {selectedEmp.status === 'deviation_alert' ? 'Clear Flag' : 'Flag Deviation'}
            </button>
            <button
              type="button"
              onClick={() => updateRecord(selectedEmp.id, { escortVerified: !selectedEmp.escortVerified })}
              className="btn-civic"
              style={{ fontSize: '10px', padding: '6px 9px' }}
            >
              Escort: {selectedEmp.escortVerified ? 'Verified' : 'Pending'}
            </button>
            {selectedEmp.driverPhone && (
              <a href={`tel:${selectedEmp.driverPhone}`} className="btn-civic" style={{ fontSize: '10px', padding: '6px 9px', textDecoration: 'none', color: 'var(--safe-emerald)' }}>
                <Phone size={11} aria-hidden="true" /> Call Driver
              </a>
            )}
            {selectedEmp.coordinates && (
              <a
                href={`https://www.openstreetmap.org/?mlat=${selectedEmp.coordinates[0]}&mlon=${selectedEmp.coordinates[1]}#map=16/${selectedEmp.coordinates[0]}/${selectedEmp.coordinates[1]}`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-civic"
                style={{ fontSize: '10px', padding: '6px 9px', textDecoration: 'none', color: 'var(--haven-blue)' }}
              >
                <ExternalLink size={11} aria-hidden="true" /> Map
              </a>
            )}
          </div>

          <div
            style={{
              backgroundColor: 'rgba(59, 130, 246, 0.08)',
              padding: '8px 10px',
              borderRadius: '6px',
              border: '1px solid rgba(59, 130, 246, 0.2)',
              fontSize: '10px',
              color: 'var(--text-secondary)',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <Lock size={12} color="#93c5fd" style={{ flexShrink: 0 }} aria-hidden="true" />
            <span>Saved in this browser only. Lantern does not stream live GPS or issue legal compliance records.</span>
          </div>
        </div>
      )}

      <ComplianceCertificateModal
        isOpen={showCertModal}
        onClose={() => setShowCertModal(false)}
        tenantName="Local Workspace"
        totalEmployees={totalEmployees}
        complianceRate={complianceRate}
        inTransitCount={inTransitCount}
        alertCount={alertCount}
      />
    </div>
  );
};
