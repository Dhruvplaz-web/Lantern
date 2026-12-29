import React from 'react';
import { Printer, Download, X, FileText, Building2, Calendar, AlertTriangle } from 'lucide-react';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  tenantName?: string;
  totalEmployees: number;
  complianceRate: number;
  inTransitCount: number;
  alertCount: number;
  isDemoData?: boolean;
}

export const ComplianceCertificateModal: React.FC<Props> = ({
  isOpen,
  onClose,
  tenantName = 'DEMO FLEET TENANT (Sample Data)',
  totalEmployees,
  complianceRate,
  inTransitCount,
  alertCount,
  isDemoData = true
}) => {
  if (!isOpen) return null;

  const summaryId = `SURAKSHIT-TRIP-SUMMARY-${new Date().getFullYear()}-${String(totalEmployees).padStart(3, '0')}`;
  const issueDate = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'long',
    year: 'numeric'
  });
  const issueTime = new Date().toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short'
  });

  const handlePrint = () => {
    window.print();
  };

  const handleExportJson = () => {
    const summaryData = {
      summaryId,
      documentType: 'Trip Summary (Not a legal or compliance certificate)',
      isDemoData,
      tenant: tenantName,
      generatedAt: new Date().toISOString(),
      tripSummary: {
        totalShiftCommuters: totalEmployees,
        monitoredInTransit: inTransitCount,
        flaggedDeviations: alertCount,
        onRoutePercentage: complianceRate
      },
      notice: 'For operational review/demo display only. Not a legal compliance certificate.'
    };

    const blob = new Blob([JSON.stringify(summaryData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${summaryId.toLowerCase()}_trip_summary.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="trip-summary-title"
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.85)',
        backdropFilter: 'blur(8px)',
        zIndex: 9999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px'
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '720px',
          maxHeight: '90vh',
          backgroundColor: '#0b0f19',
          color: '#f8fafc',
          borderRadius: '16px',
          border: '1px solid rgba(255, 255, 255, 0.12)',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.75)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden'
        }}
      >
        {/* Modal Top Bar */}
        <div
          style={{
            padding: '12px 18px',
            backgroundColor: 'rgba(15, 23, 42, 0.95)',
            borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <FileText size={18} color="var(--accent-amber, #f59e0b)" />
            <span style={{ fontSize: '13px', fontWeight: 800, color: '#f8fafc' }}>
              Night Shift Fleet Trip Summary
            </span>
            {isDemoData && (
              <span style={{ fontSize: '10px', fontWeight: 800, padding: '2px 6px', borderRadius: '4px', backgroundColor: 'rgba(245, 158, 11, 0.2)', color: '#fbbf24' }}>
                DEMO DATA
              </span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              onClick={handlePrint}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 12px',
                fontSize: '11px',
                fontWeight: 700,
                backgroundColor: 'rgba(59, 130, 246, 0.2)',
                color: '#60a5fa',
                border: '1px solid rgba(59, 130, 246, 0.4)',
                borderRadius: '6px',
                cursor: 'pointer'
              }}
            >
              <Printer size={13} />
              <span>Print / PDF</span>
            </button>

            <button
              type="button"
              onClick={handleExportJson}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 12px',
                fontSize: '11px',
                fontWeight: 700,
                backgroundColor: 'rgba(255, 255, 255, 0.05)',
                color: '#cbd5e1',
                border: '1px solid rgba(255, 255, 255, 0.12)',
                borderRadius: '6px',
                cursor: 'pointer'
              }}
            >
              <Download size={13} />
              <span>Export Trip Summary JSON</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              style={{
                padding: '6px',
                backgroundColor: 'transparent',
                border: 'none',
                color: '#94a3b8',
                cursor: 'pointer'
              }}
              aria-label="Close"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Printable Trip Summary Body */}
        <div
          id="trip-summary-printable"
          style={{
            padding: '24px 28px',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '18px',
            backgroundColor: '#0d1322'
          }}
        >
          {/* Explicit Disclaimer Header */}
          <div
            style={{
              border: '1px solid rgba(245, 158, 11, 0.45)',
              borderRadius: '12px',
              padding: '18px',
              backgroundColor: 'rgba(245, 158, 11, 0.05)',
              textAlign: 'center'
            }}
          >
            <h1
              id="trip-summary-title"
              style={{
                fontSize: '18px',
                fontWeight: 900,
                color: '#ffffff',
                margin: '0 0 8px 0'
              }}
            >
              NIGHT SHIFT FLEET TRIP SUMMARY
            </h1>

            <p style={{ fontSize: '12px', color: '#fde68a', margin: 0, lineHeight: 1.5, display: 'inline-flex', alignItems: 'center', gap: '6px', justifyContent: 'center', flexWrap: 'wrap' }}>
              <AlertTriangle size={14} color="#fbbf24" />
              <span>
                Operational summary only — <strong>this is not a legal or official compliance certificate.</strong>
              </span>
            </p>
          </div>

          {/* Summary Metadata Grid */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: '12px',
              backgroundColor: 'rgba(255, 255, 255, 0.02)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              borderRadius: '10px',
              padding: '14px'
            }}
          >
            <div>
              <div style={{ fontSize: '10px', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>
                ORGANIZATION / DEMO TENANT
              </div>
              <div style={{ fontSize: '13px', fontWeight: 800, color: '#f8fafc', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Building2 size={14} color="#60a5fa" />
                <span>{tenantName}</span>
              </div>
            </div>

            <div>
              <div style={{ fontSize: '10px', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>
                TRIP SUMMARY REFERENCE ID
              </div>
              <div style={{ fontSize: '12px', fontWeight: 800, color: '#fbbf24', marginTop: '2px', fontFamily: 'monospace' }}>
                {summaryId}
              </div>
            </div>

            <div>
              <div style={{ fontSize: '10px', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>
                GENERATED AT
              </div>
              <div style={{ fontSize: '12px', fontWeight: 600, color: '#e2e8f0', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Calendar size={13} color="#94a3b8" />
                <span>{issueDate} · {issueTime}</span>
              </div>
            </div>

            <div>
              <div style={{ fontSize: '10px', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>
                DATA SOURCE
              </div>
              <div style={{ fontSize: '12px', fontWeight: 600, color: isDemoData ? '#fbbf24' : '#e2e8f0', marginTop: '2px' }}>
                {isDemoData ? 'Demo roster & uploaded CSV session rows' : 'Uploaded CSV session rows'}
              </div>
            </div>
          </div>

          {/* Summary Table */}
          <div
            style={{
              backgroundColor: 'rgba(255, 255, 255, 0.02)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              borderRadius: '10px',
              padding: '16px'
            }}
          >
            <div style={{ fontSize: '11px', fontWeight: 800, color: '#93c5fd', textTransform: 'uppercase', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <FileText size={14} />
              <span>Roster Trip Metrics</span>
            </div>

            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px' }}>
              <tbody>
                <tr style={{ borderBottom: '1px solid rgba(255, 255, 255, 0.06)' }}>
                  <td style={{ padding: '8px 0', color: '#94a3b8' }}>Cabs / Trips in Roster</td>
                  <td style={{ padding: '8px 0', textAlign: 'right', fontWeight: 700, color: '#e2e8f0' }}>
                    {totalEmployees}
                  </td>
                </tr>
                <tr style={{ borderBottom: '1px solid rgba(255, 255, 255, 0.06)' }}>
                  <td style={{ padding: '8px 0', color: '#94a3b8' }}>Currently In Transit</td>
                  <td style={{ padding: '8px 0', textAlign: 'right', fontWeight: 700, color: '#60a5fa' }}>
                    {inTransitCount}
                  </td>
                </tr>
                <tr style={{ borderBottom: '1px solid rgba(255, 255, 255, 0.06)' }}>
                  <td style={{ padding: '8px 0', color: '#94a3b8' }}>Deviation Alerts Flagged (&gt;85m)</td>
                  <td style={{ padding: '8px 0', textAlign: 'right', fontWeight: 700, color: alertCount === 0 ? '#34d399' : '#f87171' }}>
                    {alertCount}
                  </td>
                </tr>
                <tr>
                  <td style={{ padding: '8px 0', color: '#94a3b8' }}>On-Route Roster Share</td>
                  <td style={{ padding: '8px 0', textAlign: 'right', fontWeight: 800, color: '#60a5fa', fontSize: '12px' }}>
                    {complianceRate}%
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div
            style={{
              paddingTop: '10px',
              borderTop: '1px solid rgba(255, 255, 255, 0.08)',
              fontSize: '10px',
              color: '#94a3b8'
            }}
          >
            SurakshitPath Trip Summary Export · Not a statutory audit, regulatory filing, or legal certificate.
          </div>
        </div>
      </div>
    </div>
  );
};
