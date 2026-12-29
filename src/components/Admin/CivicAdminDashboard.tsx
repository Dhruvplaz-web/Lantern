import React, { useState } from 'react';
import {
  Building,
  CheckCircle2,
  Wrench,
  ShieldAlert,
  Download,
  Construction,
  Filter,
  ExternalLink,
  MapPin,
  Eye,
  AlertTriangle,
  LogOut
} from 'lucide-react';
import { MunicipalTicket, CitizenReport } from '../../types/routing';
import {
  SAMPLE_DEMO_NOTICE,
  SAMPLE_DARK_SPOTS,
  SAMPLE_MUNICIPAL_TICKETS,
  SAMPLE_ROAD_PROJECTS,
  SAMPLE_CRIME_ZONES,
  SAMPLE_CITIZEN_REPORTS
} from './civicAdminDemoData';

interface Props {
  onHighlightEdge: (edgeId: string) => void;
  onExitDemo?: () => void;
}

type AdminTab = 'dark_spots' | 'roads' | 'crime' | 'tickets';

/**
 * Local-only Civic Admin DEMO dashboard (restored look & layout).
 * Strictly uses bundled sample data in browser state. Never calls /api/civic,
 * never writes to backend databases, and grants no real permissions.
 */
export const CivicAdminDashboard: React.FC<Props> = ({
  onHighlightEdge,
  onExitDemo
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('dark_spots');
  const [selectedWard, setSelectedWard] = useState<string>('all');
  const [tickets, setTickets] = useState<MunicipalTicket[]>(SAMPLE_MUNICIPAL_TICKETS);
  const [dispatchedWorkOrders, setDispatchedWorkOrders] = useState<string[]>([]);
  const [reportStatuses, setReportStatuses] = useState<Record<string, CitizenReport['status']>>({});
  const [exportNote, setExportNote] = useState<string | null>(null);

  const activeReports = SAMPLE_CITIZEN_REPORTS.map(r => ({
    ...r,
    status: reportStatuses[r.id] || r.status
  }));

  const pendingSampleCount = activeReports.filter(r => r.status !== 'resolved').length;

  const handleDispatchReport = (rep: CitizenReport) => {
    setReportStatuses(prev => ({ ...prev, [rep.id]: 'investigating' }));
    const shortId = rep.id.replace(/[^a-zA-Z0-9]/g, '').slice(-4) || 'DEMO';
    const newTicket: MunicipalTicket = {
      id: `DEMO-T-${shortId}`,
      title: `[Sample triage] ${rep.title}`,
      category: rep.category === 'broken_lamp' ? 'broken_lamp' : 'dark_stretch',
      locationName: rep.landmarkName,
      ward: selectedWard !== 'all' ? selectedWard : 'Sample Ward',
      reportedAt: 'Demo session only',
      status: 'in_progress',
      upvotes: rep.upvotes || 1,
      edgeId: 'edge_jspm_dark_cut'
    };
    setTickets(prev => (prev.some(t => t.id === newTicket.id) ? prev : [newTicket, ...prev]));
  };

  const handleResolveReport = (reportId: string) => {
    setReportStatuses(prev => ({ ...prev, [reportId]: 'resolved' }));
  };

  const filteredDarkSpots = SAMPLE_DARK_SPOTS.filter(s =>
    selectedWard === 'all' ? true : s.ward.toLowerCase().includes(selectedWard.toLowerCase())
  );

  const filteredRoadProjects = SAMPLE_ROAD_PROJECTS.filter(p =>
    selectedWard === 'all' ? true : p.ward.toLowerCase().includes(selectedWard.toLowerCase())
  );

  const filteredCrimeZones = SAMPLE_CRIME_ZONES.filter(c =>
    selectedWard === 'all' ? true : c.ward.toLowerCase().includes(selectedWard.toLowerCase())
  );

  const filteredTickets = tickets.filter(t =>
    selectedWard === 'all' ? true : t.ward.toLowerCase().includes(selectedWard.toLowerCase())
  );

  const triggerDownload = (content: string, mime: string, filename: string, label: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    setExportNote(`Downloaded ${label} sample file (${filename}).`);
  };

  const handleExportAuditJson = () => {
    const reportData = {
      sampleData: true,
      notice: SAMPLE_DEMO_NOTICE,
      user: 'Demo Officer',
      demoId: 'DEMO-001',
      email: 'demo@example.com',
      auditTitle: 'DEMO – sample data: Civic Infrastructure Preview',
      generatedAt: new Date().toISOString(),
      kpiSummary: {
        darkSpotCount: SAMPLE_DARK_SPOTS.length,
        totalDarkSpotDistanceKm: Number(
          (SAMPLE_DARK_SPOTS.reduce((acc, s) => acc + s.lengthMeters, 0) / 1000).toFixed(2)
        ),
        sampleSmartPolesUptimePct: 91.9,
        sampleRoadProjectsCount: SAMPLE_ROAD_PROJECTS.length,
        sampleCrimeZonesCount: SAMPLE_CRIME_ZONES.length,
        sampleReportsCount: SAMPLE_CITIZEN_REPORTS.length
      },
      prioritizedDarkSpots: SAMPLE_DARK_SPOTS,
      roadProjects: SAMPLE_ROAD_PROJECTS,
      crimeZones: SAMPLE_CRIME_ZONES,
      sampleTickets: tickets,
      sampleReports: activeReports
    };

    triggerDownload(
      JSON.stringify(reportData, null, 2),
      'application/json',
      `surakshit-civic-DEMO-sample-audit-${Date.now()}.json`,
      'JSON'
    );
  };

  const handleExportGeoJson = () => {
    const featureCollection = {
      type: 'FeatureCollection',
      metadata: {
        sampleData: true,
        notice: SAMPLE_DEMO_NOTICE,
        generator: 'Surakshit Path Civic Admin DEMO (Sample Data)',
        exportedAt: new Date().toISOString(),
        scadaStatus: 'not connected',
        totalDarkSpotSegments: SAMPLE_DARK_SPOTS.length,
        totalRoadProjects: SAMPLE_ROAD_PROJECTS.length,
        totalCrimeZones: SAMPLE_CRIME_ZONES.length
      },
      features: [
        ...SAMPLE_DARK_SPOTS.map(spot => ({
          type: 'Feature',
          properties: {
            sampleData: true,
            layer: 'Sample_DarkSpot',
            edgeId: spot.edgeId,
            name: spot.name,
            ward: spot.ward,
            roadClass: spot.roadClass,
            lengthMeters: spot.lengthMeters,
            priorityScore: spot.priorityScore,
            lightingFactor: spot.lightingFactor,
            suggestedAction: spot.suggestedAction,
            workOrderStatus: dispatchedWorkOrders.includes(spot.edgeId) ? 'DEMO_LOCAL_MARKED' : 'SAMPLE_PENDING'
          },
          geometry: {
            type: 'LineString',
            coordinates: spot.coordinates.map(c => [c[1], c[0]])
          }
        })),
        ...SAMPLE_ROAD_PROJECTS.map(proj => ({
          type: 'Feature',
          properties: {
            sampleData: true,
            layer: 'Sample_Road_Work',
            projectId: proj.id,
            name: proj.name,
            ward: proj.ward,
            budgetINR: proj.budgetINR,
            status: proj.status,
            contractor: proj.contractor,
            completionPercent: proj.completionPercent,
            roadQualityIndex: proj.roadQualityIndex
          },
          geometry: {
            type: 'LineString',
            coordinates: proj.coordinates.map(c => [c[1], c[0]])
          }
        })),
        ...SAMPLE_CRIME_ZONES.map(cz => ({
          type: 'Feature',
          properties: {
            sampleData: true,
            layer: 'Sample_Crime_Zone',
            zoneId: cz.id,
            zoneName: cz.zoneName,
            ward: cz.ward,
            riskLevel: cz.riskLevel,
            policeChowki: cz.policeChowki,
            patrolFrequency: cz.patrolFrequency,
            incidentTypes: cz.incidentTypes.join(', ')
          },
          geometry: {
            type: 'LineString',
            coordinates: cz.coordinates.map(c => [c[1], c[0]])
          }
        }))
      ]
    };

    triggerDownload(
      JSON.stringify(featureCollection, null, 2),
      'application/geo+json',
      `surakshit-civic-DEMO-sample-layers-${Date.now()}.geojson`,
      'GeoJSON'
    );
  };

  const handleExportCsv = () => {
    const csvCell = (val: string | number) => `"${String(val).replace(/"/g, '""')}"`;
    const headers = [
      'Data_Status',
      'Layer_Type',
      'Entity_ID',
      'Location_Name',
      'Ward',
      'Metric_1',
      'Metric_2',
      'Suggested_Action_Or_Contractor',
      'Status'
    ];

    const darkSpotRows = SAMPLE_DARK_SPOTS.map(spot => [
      csvCell('SAMPLE_DEMO'),
      csvCell('Dark_Spot'),
      csvCell(spot.edgeId),
      csvCell(spot.name),
      csvCell(spot.ward),
      csvCell(`${spot.lengthMeters}m`),
      csvCell(`Priority: ${spot.priorityScore}/100`),
      csvCell(spot.suggestedAction),
      csvCell(dispatchedWorkOrders.includes(spot.edgeId) ? 'DEMO_LOCAL_MARKED' : 'SAMPLE_PENDING')
    ]);

    const roadRows = SAMPLE_ROAD_PROJECTS.map(proj => [
      csvCell('SAMPLE_DEMO'),
      csvCell('Road_Work'),
      csvCell(proj.id),
      csvCell(proj.name),
      csvCell(proj.ward),
      csvCell(proj.budgetINR),
      csvCell(`Progress: ${proj.completionPercent}%`),
      csvCell(proj.contractor),
      csvCell(proj.status.toUpperCase())
    ]);

    const crimeRows = SAMPLE_CRIME_ZONES.map(cz => [
      csvCell('SAMPLE_DEMO'),
      csvCell('Crime_Zone'),
      csvCell(cz.id),
      csvCell(cz.zoneName),
      csvCell(cz.ward),
      csvCell(`Risk: ${cz.riskLevel.toUpperCase()}`),
      csvCell(`Sample count: ${cz.pastIncidents30d}/30d`),
      csvCell(cz.safetyAction),
      csvCell(cz.policeChowki)
    ]);

    const csvContent = [
      `# ${SAMPLE_DEMO_NOTICE}`,
      headers.join(','),
      ...darkSpotRows.map(r => r.join(',')),
      ...roadRows.map(r => r.join(',')),
      ...crimeRows.map(r => r.join(','))
    ].join('\n');

    triggerDownload(
      csvContent,
      'text/csv;charset=utf-8;',
      `surakshit-civic-DEMO-sample-data-${Date.now()}.csv`,
      'CSV'
    );
  };

  const handleUpdateTicketStatus = (ticketId: string, newStatus: MunicipalTicket['status']) => {
    setTickets(prev =>
      prev.map(t => (t.id === ticketId ? { ...t, status: newStatus } : t))
    );
  };

  const handleIssueWorkOrder = (edgeId: string) => {
    setDispatchedWorkOrders(prev => (prev.includes(edgeId) ? prev : [...prev, edgeId]));
  };

  const totalDarkSpotKm = (
    filteredDarkSpots.reduce((acc, s) => acc + s.lengthMeters, 0) / 1000
  ).toFixed(1);

  return (
    <div className="civic-demo-root" data-testid="civic-demo-dashboard">
      {/* Permanent DEMO Banner */}
      <div className="civic-demo-banner" role="note" data-testid="civic-demo-banner">
        <div className="civic-demo-banner-text">
          <AlertTriangle size={14} aria-hidden="true" style={{ flexShrink: 0 }} />
          <span>
            <strong>DEMO – sample data</strong> · Signed in as Demo Officer (DEMO-001 · demo@example.com).
            Local preview only; changes are not saved to /api/civic and grant no permissions.
          </span>
        </div>
        {onExitDemo && (
          <button
            type="button"
            onClick={onExitDemo}
            className="btn-civic civic-demo-exit-btn"
            data-testid="civic-demo-exit-btn"
          >
            <LogOut size={12} aria-hidden="true" />
            <span>Exit Demo</span>
          </button>
        )}
      </div>

      {/* Header Card */}
      <div className="civic-demo-header">
        <div className="civic-demo-header-main">
          <div className="civic-demo-header-icon" aria-hidden="true">
            <Building size={18} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="civic-demo-header-title">
              Civic Admin Infrastructure Cockpit
            </div>
            <div className="civic-demo-header-sub">
              Demo preview · Streetlight inventory, road works &amp; sample reports
            </div>
          </div>
        </div>

        <div className="civic-demo-badges">
          <span className="civic-demo-badge-scada" data-testid="civic-demo-scada-status">
            SCADA: not connected
          </span>
          <span className="civic-demo-badge-sdg">
            SDG 11
          </span>
        </div>
      </div>

      {/* Sample Reports Notice */}
      {pendingSampleCount > 0 && (
        <div
          role="button"
          tabIndex={0}
          onClick={() => setActiveTab('tickets')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setActiveTab('tickets');
            }
          }}
          className="civic-demo-notice"
          title="Click to review sample reports"
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '12px', fontWeight: 800, color: 'var(--danger-crimson)' }}>
              {pendingSampleCount} Sample {pendingSampleCount === 1 ? 'report' : 'reports'}
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
              Placeholder triage queue for demo walkthroughs (not submitted from /api/civic)
            </div>
          </div>

          <span className="civic-demo-notice-cta">
            Review →
          </span>
        </div>
      )}

      {/* Ward Filter Bar */}
      <div className="civic-demo-filter-bar">
        <label htmlFor="civic-demo-ward-select" className="civic-demo-filter-label">
          <Filter size={13} color="var(--accent-amber)" aria-hidden="true" />
          <span>Ward Filter:</span>
        </label>

        <select
          id="civic-demo-ward-select"
          value={selectedWard}
          onChange={(e) => setSelectedWard(e.target.value)}
          className="civic-demo-select"
          aria-label="Filter sample items by ward"
        >
          <option value="all">All Wards (Sample)</option>
          <option value="ward 9">PMC Ward 9 (Baner-Balewadi-Pashan)</option>
          <option value="ward 21">PCMC Ward 21 (Tathawade-Punawale)</option>
          <option value="ward 24">PCMC Ward 24 (Wakad-Hinjawadi Link)</option>
          <option value="ward 12">PMC Ward 12 (Kothrud-Bavdhan)</option>
        </select>
      </div>

      {/* 5-Metric KPI Grid */}
      <div className="civic-demo-kpi-grid" data-testid="civic-demo-kpis">
        <div className="civic-demo-kpi-card">
          <div className="civic-demo-kpi-label">DARK SPOTS</div>
          <div className="mono-num civic-demo-kpi-value" style={{ color: 'var(--danger-crimson)' }}>
            {filteredDarkSpots.length}
          </div>
          <div className="civic-demo-kpi-sub">{totalDarkSpotKm}km sample</div>
        </div>

        <div className="civic-demo-kpi-card">
          <div className="civic-demo-kpi-label">SMART POLES</div>
          <div className="mono-num civic-demo-kpi-value" style={{ color: 'var(--safe-emerald)' }}>
            91.9%
          </div>
          <div className="civic-demo-kpi-sub">sample figure</div>
        </div>

        <div className="civic-demo-kpi-card">
          <div className="civic-demo-kpi-label">ROAD WORKS</div>
          <div className="mono-num civic-demo-kpi-value" style={{ color: 'var(--accent-amber)' }}>
            {filteredRoadProjects.length}
          </div>
          <div className="civic-demo-kpi-sub">₹15.4 Cr sample</div>
        </div>

        <div className="civic-demo-kpi-card">
          <div className="civic-demo-kpi-label">CRIME ZONES</div>
          <div className="mono-num civic-demo-kpi-value" style={{ color: 'var(--haven-blue)' }}>
            {filteredCrimeZones.length}
          </div>
          <div className="civic-demo-kpi-sub">sample beats</div>
        </div>

        <button
          type="button"
          onClick={() => setActiveTab('tickets')}
          className={`civic-demo-kpi-card civic-demo-kpi-btn ${pendingSampleCount > 0 ? 'has-pending' : ''}`}
        >
          <div className="civic-demo-kpi-label" style={{ color: pendingSampleCount > 0 ? 'var(--danger-crimson)' : undefined }}>
            SAMPLE REPORTS
          </div>
          <div
            className="mono-num civic-demo-kpi-value"
            style={{ color: pendingSampleCount > 0 ? 'var(--danger-crimson)' : 'var(--accent-amber)' }}
          >
            {activeReports.length}
          </div>
          <div className="civic-demo-kpi-sub" style={{ color: pendingSampleCount > 0 ? 'var(--danger-crimson)' : undefined }}>
            {pendingSampleCount} open
          </div>
        </button>
      </div>

      {/* 4-Way Tab Switcher */}
      <div className="civic-demo-tabs" role="tablist" aria-label="Civic Admin demo sections">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'dark_spots'}
          onClick={() => setActiveTab('dark_spots')}
          className={`civic-demo-tab ${activeTab === 'dark_spots' ? 'active' : ''}`}
        >
          Streetlights
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'roads'}
          onClick={() => setActiveTab('roads')}
          className={`civic-demo-tab ${activeTab === 'roads' ? 'active' : ''}`}
        >
          Road Works
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'crime'}
          onClick={() => setActiveTab('crime')}
          className={`civic-demo-tab ${activeTab === 'crime' ? 'active' : ''}`}
        >
          Crime Zones
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'tickets'}
          onClick={() => setActiveTab('tickets')}
          className={`civic-demo-tab ${activeTab === 'tickets' ? 'active' : ''}`}
        >
          <span>Citizen Triage</span>
          {pendingSampleCount > 0 && (
            <span className="civic-demo-tab-count">{pendingSampleCount}</span>
          )}
        </button>
      </div>

      {/* Export Action Strip */}
      <div className="civic-demo-export-bar">
        <span className="civic-demo-export-label">
          EXPORT SAMPLE DATA:
        </span>

        <div className="civic-demo-export-btns">
          <button
            type="button"
            onClick={handleExportGeoJson}
            className="btn-civic btn-primary-amber civic-demo-export-btn"
            title="Export sample GeoJSON marked as demo data"
          >
            <Download size={11} aria-hidden="true" /> GeoJSON
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="btn-civic civic-demo-export-btn"
            title="Export sample CSV marked as demo data"
          >
            <Download size={11} aria-hidden="true" /> CSV
          </button>

          <button
            type="button"
            onClick={handleExportAuditJson}
            className="btn-civic civic-demo-export-btn"
            title="Export sample JSON marked as demo data"
          >
            <Download size={11} aria-hidden="true" /> JSON
          </button>
        </div>
      </div>

      {exportNote && (
        <div role="status" className="civic-demo-export-note">
          {exportNote}
        </div>
      )}

      {/* TAB 1: STREETLIGHTS & DARK SPOTS */}
      {activeTab === 'dark_spots' && (
        <div className="civic-demo-list">
          <div className="civic-demo-list-head">
            <span>PRIORITIZED DARK SPOTS ({filteredDarkSpots.length})</span>
            <span style={{ color: 'var(--accent-amber)' }}>Sample corridors</span>
          </div>

          {filteredDarkSpots.length === 0 && (
            <div className="civic-demo-empty">No sample dark spots match this ward filter.</div>
          )}

          {filteredDarkSpots.map((spot) => {
            const isWorkOrderIssued = dispatchedWorkOrders.includes(spot.edgeId);

            return (
              <div key={spot.edgeId} className="civic-demo-item-card">
                <div className="civic-demo-item-top">
                  <div style={{ minWidth: 0 }}>
                    <button
                      type="button"
                      onClick={() => onHighlightEdge(spot.edgeId)}
                      className="civic-demo-item-link"
                      title="Highlight this sample corridor on the map"
                    >
                      <span>{spot.name}</span>
                      <ExternalLink size={10} aria-hidden="true" style={{ flexShrink: 0 }} />
                    </button>
                    <div className="civic-demo-item-meta">
                      {spot.ward} · Length: <strong style={{ color: 'var(--text-primary)' }}>{spot.lengthMeters}m</strong>
                    </div>
                  </div>

                  <div className="civic-demo-pill civic-demo-pill-danger">
                    Risk: {spot.priorityScore}/100
                  </div>
                </div>

                <div className="civic-demo-item-body">
                  <strong>Suggested Action:</strong> {spot.suggestedAction}
                </div>

                <div className="civic-demo-item-footer">
                  <span className="civic-demo-item-meta">
                    Illumination (sample):{' '}
                    <strong style={{ color: 'var(--danger-crimson)' }}>
                      {(spot.lightingFactor * 100).toFixed(0)}%
                    </strong>
                  </span>

                  <button
                    type="button"
                    onClick={() => handleIssueWorkOrder(spot.edgeId)}
                    className="btn-civic civic-demo-action-btn"
                    style={{
                      backgroundColor: isWorkOrderIssued ? 'rgba(16, 185, 129, 0.18)' : undefined,
                      color: isWorkOrderIssued ? 'var(--safe-emerald)' : undefined,
                      borderColor: isWorkOrderIssued ? 'var(--safe-emerald)' : undefined
                    }}
                  >
                    {isWorkOrderIssued ? (
                      <>
                        <CheckCircle2 size={10} aria-hidden="true" /> Sample tender marked (local)
                      </>
                    ) : (
                      <>
                        <Wrench size={10} aria-hidden="true" /> Mark Sample Tender
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 2: ROAD WORKS */}
      {activeTab === 'roads' && (
        <div className="civic-demo-list">
          <div className="civic-demo-list-head">
            <span>ROAD WORKS ({filteredRoadProjects.length})</span>
            <span style={{ color: 'var(--safe-emerald)' }}>Sample projects</span>
          </div>

          {filteredRoadProjects.length === 0 && (
            <div className="civic-demo-empty">No sample road works match this ward filter.</div>
          )}

          {filteredRoadProjects.map((proj) => {
            const statusColor =
              proj.status === 'completed'
                ? 'var(--safe-emerald)'
                : proj.status === 'in_progress'
                ? 'var(--accent-amber)'
                : 'var(--haven-blue)';

            return (
              <div key={proj.id} className="civic-demo-item-card">
                <div className="civic-demo-item-top">
                  <div style={{ minWidth: 0 }}>
                    <button
                      type="button"
                      onClick={() => onHighlightEdge(proj.edgeId)}
                      className="civic-demo-item-link"
                      style={{ color: 'var(--text-primary)' }}
                      title="Inspect sample road alignment on map"
                    >
                      <Construction size={13} color="var(--accent-amber)" aria-hidden="true" style={{ flexShrink: 0 }} />
                      <span>{proj.name}</span>
                    </button>
                    <div className="civic-demo-item-meta">
                      [{proj.id}] · {proj.ward}
                    </div>
                  </div>

                  <span className="civic-demo-pill" style={{ color: statusColor, borderColor: statusColor }}>
                    {proj.status.replace('_', ' ')}
                  </span>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                  <div className="civic-demo-item-footer" style={{ fontSize: '10px', color: 'var(--text-secondary)' }}>
                    <span>Progress: <strong style={{ color: 'var(--text-primary)' }}>{proj.completionPercent}%</strong></span>
                    <span>Budget: <strong style={{ color: 'var(--accent-amber)' }}>{proj.budgetINR}</strong></span>
                  </div>
                  <div style={{ width: '100%', height: '5px', backgroundColor: 'rgba(255, 255, 255, 0.08)', borderRadius: '3px', overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${proj.completionPercent}%`,
                        height: '100%',
                        backgroundColor: proj.completionPercent === 100 ? 'var(--safe-emerald)' : 'var(--accent-amber)',
                        borderRadius: '3px'
                      }}
                    />
                  </div>
                </div>

                <div className="civic-demo-item-footer civic-demo-item-meta">
                  <span>Contractor: <strong style={{ color: 'var(--text-secondary)' }}>{proj.contractor}</strong></span>
                  <span>Target: <strong style={{ color: 'var(--text-primary)' }}>{proj.targetDate}</strong></span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 3: CRIME ZONES */}
      {activeTab === 'crime' && (
        <div className="civic-demo-list">
          <div className="civic-demo-list-head">
            <span>CRIME ZONES ({filteredCrimeZones.length})</span>
            <span style={{ color: 'var(--danger-crimson)' }}>Sample zones</span>
          </div>

          {filteredCrimeZones.length === 0 && (
            <div className="civic-demo-empty">No sample crime zones match this ward filter.</div>
          )}

          {filteredCrimeZones.map((cz) => {
            const riskBadgeColor =
              cz.riskLevel === 'critical'
                ? 'var(--danger-crimson)'
                : cz.riskLevel === 'high'
                ? 'var(--accent-amber)'
                : 'var(--haven-blue)';

            return (
              <div key={cz.id} className="civic-demo-item-card">
                <div className="civic-demo-item-top">
                  <div style={{ minWidth: 0 }}>
                    <button
                      type="button"
                      onClick={() => onHighlightEdge(cz.edgeId)}
                      className="civic-demo-item-link"
                      style={{ color: 'var(--text-primary)' }}
                      title="Inspect sample zone on map"
                    >
                      <ShieldAlert size={13} color="var(--danger-crimson)" aria-hidden="true" style={{ flexShrink: 0 }} />
                      <span>{cz.zoneName}</span>
                    </button>
                    <div className="civic-demo-item-meta">
                      {cz.ward} · {cz.policeChowki}
                    </div>
                  </div>

                  <span className="civic-demo-pill" style={{ color: riskBadgeColor, borderColor: riskBadgeColor }}>
                    {cz.riskLevel} Risk
                  </span>
                </div>

                <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                  {cz.incidentTypes.map((inc, i) => (
                    <span
                      key={i}
                      style={{
                        fontSize: '9px',
                        padding: '2px 6px',
                        borderRadius: '3px',
                        backgroundColor: 'rgba(255, 255, 255, 0.05)',
                        border: '1px solid var(--border-subtle)',
                        color: 'var(--text-secondary)'
                      }}
                    >
                      {inc}
                    </span>
                  ))}
                </div>

                <div className="civic-demo-item-body">
                  <strong>Suggested Action:</strong> {cz.safetyAction}
                </div>

                <div className="civic-demo-item-footer civic-demo-item-meta">
                  <span>Patrol: <strong style={{ color: 'var(--safe-emerald)' }}>{cz.patrolFrequency}</strong></span>
                  <span className="mono-num" style={{ color: 'var(--danger-crimson)', fontWeight: 700 }}>
                    {cz.pastIncidents30d} sample count / 30d
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 4: CITIZEN TRIAGE (SAMPLE REPORTS) */}
      {activeTab === 'tickets' && (
        <div className="civic-demo-list">
          <div className="civic-demo-list-head">
            <span>SAMPLE REPORTS &amp; TRIAGE ({filteredTickets.length + activeReports.length})</span>
            <span style={{ color: 'var(--accent-amber)' }}>Local state only</span>
          </div>

          <div style={{ fontSize: '10px', color: 'var(--accent-amber)', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            Sample reports ({activeReports.length})
          </div>

          {activeReports.map(rep => {
            const isResolved = rep.status === 'resolved';
            const isInvestigating = rep.status === 'investigating';
            const urgencyColor =
              rep.urgency === 'high'
                ? 'var(--danger-crimson)'
                : rep.urgency === 'medium'
                ? 'var(--accent-amber)'
                : 'var(--haven-blue)';

            return (
              <div
                key={rep.id}
                className="civic-demo-item-card"
                style={{
                  backgroundColor: isResolved
                    ? 'rgba(16, 185, 129, 0.05)'
                    : isInvestigating
                    ? 'rgba(245, 158, 11, 0.08)'
                    : 'rgba(239, 68, 68, 0.06)',
                  borderColor: isResolved
                    ? 'var(--safe-emerald)'
                    : isInvestigating
                    ? 'var(--accent-amber)'
                    : 'rgba(239, 68, 68, 0.35)'
                }}
              >
                <div className="civic-demo-item-top">
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginBottom: '2px' }}>
                      <span
                        style={{
                          fontSize: '9px',
                          fontWeight: 800,
                          padding: '1px 6px',
                          borderRadius: '4px',
                          backgroundColor: 'rgba(255, 255, 255, 0.06)',
                          color: urgencyColor,
                          textTransform: 'uppercase'
                        }}
                      >
                        {rep.urgency} urgency
                      </span>
                      <span className="civic-demo-item-meta">
                        ID: {rep.id} · {rep.category.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-primary)' }}>
                      {rep.title}
                    </div>
                    <div className="civic-demo-item-meta" style={{ display: 'flex', alignItems: 'center', gap: '4px', marginTop: '2px', flexWrap: 'wrap' }}>
                      <MapPin size={11} color="var(--accent-amber)" aria-hidden="true" />
                      <span>{rep.landmarkName}</span>
                    </div>
                  </div>

                  <span
                    className="civic-demo-pill"
                    style={{
                      color: isResolved ? 'var(--safe-emerald)' : isInvestigating ? 'var(--accent-amber)' : 'var(--danger-crimson)',
                      borderColor: isResolved ? 'var(--safe-emerald)' : isInvestigating ? 'var(--accent-amber)' : 'var(--danger-crimson)'
                    }}
                  >
                    {isResolved ? 'RESOLVED (LOCAL)' : isInvestigating ? 'IN REVIEW (LOCAL)' : 'PENDING'}
                  </span>
                </div>

                {rep.description && (
                  <div
                    style={{
                      fontSize: '11px',
                      color: 'var(--text-secondary)',
                      backgroundColor: 'var(--surface-card)',
                      padding: '6px 8px',
                      borderRadius: '6px',
                      border: '1px solid var(--border-subtle)'
                    }}
                  >
                    {rep.description}
                  </div>
                )}

                <div className="civic-demo-report-actions">
                  <button
                    type="button"
                    onClick={() => onHighlightEdge('edge_jspm_dark_cut')}
                    className="btn-civic civic-demo-action-btn"
                    title="Locate sample stretch on map"
                  >
                    <Eye size={11} aria-hidden="true" /> Map View
                  </button>

                  {!isInvestigating && !isResolved && (
                    <button
                      type="button"
                      onClick={() => handleDispatchReport(rep)}
                      className="btn-civic btn-primary-amber civic-demo-action-btn"
                      title="Mark report in review in this demo session only"
                    >
                      <Wrench size={11} aria-hidden="true" /> Mark In Review
                    </button>
                  )}

                  {!isResolved && (
                    <button
                      type="button"
                      onClick={() => handleResolveReport(rep.id)}
                      className="btn-civic civic-demo-action-btn"
                      style={{ color: 'var(--safe-emerald)', borderColor: 'var(--safe-emerald)' }}
                      title="Mark sample report resolved locally"
                    >
                      <CheckCircle2 size={11} aria-hidden="true" /> Mark Resolved
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {filteredTickets.length === 0 && (
            <div className="civic-demo-empty">No sample tickets match this ward filter.</div>
          )}

          {filteredTickets.map((t) => {
            const statusColor =
              t.status === 'resolved'
                ? 'var(--safe-emerald)'
                : t.status === 'in_progress'
                ? 'var(--accent-amber)'
                : 'var(--danger-crimson)';

            return (
              <div key={t.id} className="civic-demo-ticket-row">
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-primary)' }}>
                    [{t.id}] {t.title}
                  </div>
                  <div className="civic-demo-item-meta">
                    {t.locationName} · {t.ward} · <strong>{t.upvotes} sample upvotes</strong>
                  </div>
                </div>

                <div className="civic-demo-ticket-actions">
                  <span className="civic-demo-pill" style={{ color: statusColor, borderColor: statusColor }}>
                    {t.status.replace('_', ' ')}
                  </span>

                  {t.status === 'pending' && (
                    <button
                      type="button"
                      onClick={() => handleUpdateTicketStatus(t.id, 'in_progress')}
                      className="btn-civic civic-demo-action-btn"
                    >
                      Start
                    </button>
                  )}

                  {t.status === 'in_progress' && (
                    <button
                      type="button"
                      onClick={() => handleUpdateTicketStatus(t.id, 'resolved')}
                      className="btn-civic civic-demo-action-btn"
                      style={{ color: 'var(--safe-emerald)' }}
                    >
                      Resolve
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default CivicAdminDashboard;
