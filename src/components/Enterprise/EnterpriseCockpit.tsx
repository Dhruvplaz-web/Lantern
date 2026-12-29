import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Building2,
  Upload,
  Download,
  CheckCircle2,
  FileSpreadsheet,
  Award,
  AlertTriangle
} from 'lucide-react';
import { ComplianceCertificateModal } from './ComplianceCertificateModal';
import { EnterpriseKpiGrid } from './EnterpriseKpiGrid';
import { EnterpriseFleetMap } from './EnterpriseFleetMap';
import { EnterpriseRosterTable } from './EnterpriseRosterTable';
import { EnterpriseInspectorPanel } from './EnterpriseInspectorPanel';
import {
  ShiftEmployeeRecord,
  INITIAL_DEMO_ROSTER,
  parseShiftRosterCsv,
  computeFleetKpis,
  buildTripSummaryCsv
} from './enterpriseCsv';

export type { ShiftEmployeeRecord };

const STORAGE_ROSTER_KEY = 'lantern_enterprise_roster_v1';

function loadInitialRoster(fallback: ShiftEmployeeRecord[]): ShiftEmployeeRecord[] {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage.getItem(STORAGE_ROSTER_KEY) : null;
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
  } catch {
    // ignore corrupt storage
  }
  return fallback;
}

export interface EnterpriseCockpitProps {
  initialRoster?: ShiftEmployeeRecord[];
  isLoading?: boolean;
  loadError?: string | null;
}

export const EnterpriseCockpit: React.FC<EnterpriseCockpitProps> = ({
  initialRoster,
  isLoading = false,
  loadError = null
}) => {
  const [roster, setRoster] = useState<ShiftEmployeeRecord[]>(() =>
    initialRoster !== undefined ? initialRoster : loadInitialRoster(INITIAL_DEMO_ROSTER)
  );
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedEmp, setSelectedEmp] = useState<ShiftEmployeeRecord | null>(
    () => roster.find((r) => r.status === 'deviation_alert') || roster[0] || null
  );
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [auditBanner, setAuditBanner] = useState<string | null>(null);
  const [csvErrors, setCsvErrors] = useState<string[]>([]);
  const [showCertModal, setShowCertModal] = useState<boolean>(false);
  const [mapFocusTrigger, setMapFocusTrigger] = useState<number>(0);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const bannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exportTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    try {
      if (initialRoster === undefined && typeof window !== 'undefined') {
        window.localStorage.setItem(STORAGE_ROSTER_KEY, JSON.stringify(roster));
      }
    } catch {
      // ignore storage errors
    }
  }, [roster, initialRoster]);

  useEffect(() => {
    return () => {
      if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
      if (exportTimerRef.current) clearTimeout(exportTimerRef.current);
    };
  }, []);

  const showTimedBanner = (msg: string) => {
    if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    setAuditBanner(msg);
    bannerTimerRef.current = setTimeout(() => {
      setAuditBanner(null);
      bannerTimerRef.current = null;
    }, 8000);
  };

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

  const kpis = useMemo(() => computeFleetKpis(roster), [roster]);
  const hasDemoRows = useMemo(() => roster.some((r) => r.isDemo), [roster]);

  const handleGenerateTripSummaryExport = () => {
    if (roster.length === 0) {
      setCsvErrors(['Cannot export trip summary: roster has 0 rows.']);
      return;
    }
    setIsExporting(true);
    if (exportTimerRef.current) clearTimeout(exportTimerRef.current);
    exportTimerRef.current = setTimeout(() => {
      exportTimerRef.current = null;
      setIsExporting(false);

      const csvContent = buildTripSummaryCsv(roster);
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', url);
      link.setAttribute(
        'download',
        `SurakshitPath_Fleet_Trip_Summary_${new Date().toISOString().slice(0, 10)}.csv`
      );
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      showTimedBanner(
        `Fleet Trip Summary CSV downloaded (${kpis.totalEmployees} rows, ${kpis.onRoutePercent}% on-route). Operational export — not a legal certificate.`
      );
    }, 300);
  };

  const handleDownloadTemplate = () => {
    const template =
      'Employee ID,Employee Name,Department,Shift Window,Cab Number,Driver Name,Driver Phone,Vendor Name,Pickup Address,Drop Address,Lat,Lng,CrossTrackMeters,EscortRecorded,Status\n' +
      'EMP-1001,Kavita Nair,Data Engineering,21:00 - 05:30 IST,MH 12 AB 1234,Ganesh Shinde,+91 98220 00111,SwiftTransit,Hinjawadi Phase 1,Baner Main Road,18.5912,73.7389,12,yes,in_transit\n' +
      'EMP-1002,Sneha Patil,DevOps & Cloud,22:00 - 06:30 IST,MH 14 CD 5678,Sunil Jadhav,,Hinjawadi Logistics,Magarpatta Tower 3,Kalyani Nagar,,,,no,in_transit';
    const blob = new Blob([template], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'surakshitpath_shift_roster_template.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onerror = () => {
      setCsvErrors([`Could not read "${file.name}". Please check file permissions.`]);
    };
    reader.onload = (e) => {
      const text = typeof e.target?.result === 'string' ? e.target.result : '';
      const result = parseShiftRosterCsv(text);
      setCsvErrors(result.errors);

      if (result.records.length > 0) {
        setRoster((prev) => [...result.records, ...prev]);
        setSelectedEmp(result.records[0]);
        showTimedBanner(
          `Imported ${result.records.length} row${result.records.length === 1 ? '' : 's'} from "${file.name}"${result.errors.length > 0 ? ` (${result.errors.length} line warning/error${result.errors.length === 1 ? '' : 's'} below)` : ''}.`
        );
      } else {
        setAuditBanner(null);
      }
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  const handleCenterMap = (emp: ShiftEmployeeRecord) => {
    setSelectedEmp(emp);
    setMapFocusTrigger((n) => n + 1);
  };

  return (
    <div className="enterprise-root" data-testid="enterprise-cockpit">
      {/* Enterprise Header */}
      <div className="enterprise-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, flex: '1 1 240px' }}>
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
              border: '1px solid rgba(59, 130, 246, 0.3)',
              flexShrink: 0
            }}
          >
            <Building2 size={20} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <h2 style={{ fontSize: '15px', fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>
                Enterprise Cab Shield &amp; Transport Desk
              </h2>
              <span
                style={{
                  fontSize: '10px',
                  fontWeight: 800,
                  padding: '2px 8px',
                  borderRadius: '10px',
                  backgroundColor: 'rgba(245, 158, 11, 0.15)',
                  color: '#fbbf24',
                  border: '1px solid rgba(245, 158, 11, 0.35)'
                }}
              >
                {hasDemoRows ? 'DEMO DATA · SAMPLE TENANT' : 'CSV SESSION DATA'}
              </span>
            </div>
            <p style={{ margin: '2px 0 0', fontSize: '11px', color: 'var(--text-muted)' }}>
              Night shift fleet roster demo &amp; CSV trip summary (not a legal or regulatory audit tool)
            </p>
          </div>
        </div>

        <div className="enterprise-actions">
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
            title="Download CSV shift roster template"
            className="btn-civic"
            style={{
              display: 'inline-flex',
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
              display: 'inline-flex',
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
              display: 'inline-flex',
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
            title="View & Print Fleet Trip Summary (not a legal certificate)"
          >
            <Award size={13} />
            <span>Trip Summary</span>
          </button>

          <button
            type="button"
            onClick={handleGenerateTripSummaryExport}
            disabled={isExporting}
            className="btn-civic"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 12px',
              fontSize: '11px',
              fontWeight: 700,
              backgroundColor: '#2563eb',
              color: '#ffffff',
              border: 'none',
              borderRadius: '8px',
              cursor: isExporting ? 'wait' : 'pointer'
            }}
            title="Download fleet roster trip summary CSV (demo/session data)"
          >
            <Download size={13} />
            <span>{isExporting ? 'Exporting Summary...' : 'Export Trip Summary'}</span>
          </button>
        </div>
      </div>

      {csvErrors.length > 0 && (
        <div
          role="alert"
          style={{
            padding: '10px 14px',
            backgroundColor: 'rgba(239, 68, 68, 0.12)',
            border: '1px solid rgba(239, 68, 68, 0.4)',
            borderRadius: '8px',
            color: '#fecaca',
            fontSize: '12px',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', fontWeight: 800 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <AlertTriangle size={14} color="#f87171" />
              CSV Import Issues ({csvErrors.length})
            </span>
            <button
              type="button"
              onClick={() => setCsvErrors([])}
              style={{ background: 'none', border: 'none', color: '#fecaca', cursor: 'pointer', fontSize: '11px', textDecoration: 'underline' }}
            >
              Dismiss
            </button>
          </div>
          <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '11px' }}>
            {csvErrors.map((err, i) => (
              <li key={i}>{err}</li>
            ))}
          </ul>
        </div>
      )}

      {auditBanner && (
        <div
          role="status"
          style={{
            padding: '10px 14px',
            backgroundColor: 'rgba(16, 185, 129, 0.12)',
            border: '1px solid var(--safe-emerald)',
            borderRadius: '8px',
            color: 'var(--safe-emerald)',
            fontSize: '12px',
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            gap: '8px'
          }}
        >
          <CheckCircle2 size={16} />
          <span>{auditBanner}</span>
        </div>
      )}

      {/* Dynamic KPI Stat Cards computed strictly from roster */}
      <EnterpriseKpiGrid kpis={kpis} />

      {/* OpenStreetMap Fleet View (synced with active filters) */}
      <EnterpriseFleetMap
        roster={filteredRoster}
        selectedEmp={selectedEmp}
        onSelectEmp={setSelectedEmp}
        focusTrigger={mapFocusTrigger}
      />

      {/* Responsive Grid: Shift Roster Table & Selected Employee Inspection Panel */}
      <div className="enterprise-main-grid">
        <EnterpriseRosterTable
          roster={roster}
          filteredRoster={filteredRoster}
          filterStatus={filterStatus}
          searchQuery={searchQuery}
          selectedEmp={selectedEmp}
          isLoading={isLoading}
          loadError={loadError}
          onFilterChange={setFilterStatus}
          onSearchChange={setSearchQuery}
          onSelectEmp={setSelectedEmp}
          onCenterMap={handleCenterMap}
          onResetFilters={() => {
            setFilterStatus('all');
            setSearchQuery('');
          }}
        />

        <div className="enterprise-desktop-inspector">
          <EnterpriseInspectorPanel selectedEmp={selectedEmp} onCenterMap={handleCenterMap} />
        </div>
      </div>

      {/* Fleet Trip Summary Modal (Not a Legal Certificate) */}
      <ComplianceCertificateModal
        isOpen={showCertModal}
        onClose={() => setShowCertModal(false)}
        tenantName={hasDemoRows ? 'DEMO FLEET TENANT (Sample Data)' : 'CSV ROSTER SESSION'}
        totalEmployees={kpis.totalEmployees}
        complianceRate={kpis.onRoutePercent}
        inTransitCount={kpis.inTransitCount}
        alertCount={kpis.alertCount}
      />
    </div>
  );
};
