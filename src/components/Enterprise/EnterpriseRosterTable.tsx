import React from 'react';
import { Search, ChevronRight, ChevronDown, Car } from 'lucide-react';
import { ShiftEmployeeRecord, formatDisplayValue } from './enterpriseCsv';
import { EnterpriseInspectorPanel } from './EnterpriseInspectorPanel';

interface Props {
  roster: ShiftEmployeeRecord[];
  filteredRoster: ShiftEmployeeRecord[];
  filterStatus: string;
  searchQuery: string;
  selectedEmp: ShiftEmployeeRecord | null;
  isLoading?: boolean;
  loadError?: string | null;
  onFilterChange: (status: string) => void;
  onSearchChange: (q: string) => void;
  onSelectEmp: (emp: ShiftEmployeeRecord) => void;
  onCenterMap?: (emp: ShiftEmployeeRecord) => void;
  onResetFilters: () => void;
}

export const EnterpriseRosterTable: React.FC<Props> = ({
  roster,
  filteredRoster,
  filterStatus,
  searchQuery,
  selectedEmp,
  isLoading = false,
  loadError = null,
  onFilterChange,
  onSearchChange,
  onSelectEmp,
  onCenterMap,
  onResetFilters
}) => {
  const renderStatusPill = (status: ShiftEmployeeRecord['status']) => (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        fontSize: '9px',
        fontWeight: 800,
        padding: '2px 6px',
        borderRadius: '4px',
        whiteSpace: 'nowrap',
        flexShrink: 0,
        backgroundColor:
          status === 'deviation_alert'
            ? 'rgba(239, 68, 68, 0.18)'
            : status === 'safe_arrival'
              ? 'rgba(16, 185, 129, 0.18)'
              : 'rgba(59, 130, 246, 0.18)',
        color:
          status === 'deviation_alert'
            ? '#f87171'
            : status === 'safe_arrival'
              ? 'var(--safe-emerald)'
              : '#60a5fa',
        border: `1px solid ${
          status === 'deviation_alert'
            ? 'rgba(239, 68, 68, 0.4)'
            : status === 'safe_arrival'
              ? 'rgba(16, 185, 129, 0.4)'
              : 'rgba(59, 130, 246, 0.4)'
        }`
      }}
    >
      {status === 'deviation_alert' ? 'OFF ROUTE' : status === 'safe_arrival' ? 'ARRIVED' : 'IN TRANSIT'}
    </span>
  );
  return (
    <div
      style={{
        backgroundColor: 'var(--surface-elevated, #16181f)',
        borderRadius: '12px',
        border: '1px solid rgba(255, 255, 255, 0.08)',
        padding: '14px',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
        minWidth: 0
      }}
    >
      {/* Search & Filter Bar */}
      <div className="enterprise-filter-bar">
        <div
          style={{
            flex: '1 1 180px',
            minWidth: 0,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            backgroundColor: 'rgba(255, 255, 255, 0.04)',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            borderRadius: '8px',
            padding: '6px 10px',
            boxSizing: 'border-box'
          }}
        >
          <Search size={14} color="var(--text-muted)" />
          <input
            type="text"
            aria-label="Search roster by employee, cab plate, ID, or department"
            placeholder="Search employee, cab plate, or department..."
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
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

        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
          {(['all', 'in_transit', 'deviation_alert', 'safe_arrival'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => onFilterChange(tab)}
              aria-pressed={filterStatus === tab}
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

      {/* Loading / Error / Empty States */}
      {isLoading ? (
        <div role="status" style={{ padding: '24px 12px', textAlign: 'center', fontSize: '12px', color: 'var(--text-muted)' }}>
          Loading fleet roster...
        </div>
      ) : loadError ? (
        <div
          role="alert"
          style={{
            padding: '14px',
            borderRadius: '8px',
            backgroundColor: 'rgba(239, 68, 68, 0.12)',
            border: '1px solid rgba(239, 68, 68, 0.35)',
            fontSize: '12px',
            color: '#fecaca'
          }}
        >
          {loadError}
        </div>
      ) : roster.length === 0 ? (
        <div style={{ padding: '24px 12px', textAlign: 'center', fontSize: '12px', color: 'var(--text-muted)' }}>
          No shift roster rows loaded. Upload a CSV roster to inspect trips.
        </div>
      ) : filteredRoster.length === 0 ? (
        <div style={{ padding: '24px 12px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
          <Car size={24} style={{ opacity: 0.4 }} />
          <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            No roster entries match your current search or filter.
          </div>
          <button
            type="button"
            onClick={onResetFilters}
            style={{
              padding: '5px 10px',
              fontSize: '11px',
              fontWeight: 700,
              borderRadius: '6px',
              backgroundColor: 'rgba(59, 130, 246, 0.16)',
              color: '#93c5fd',
              border: '1px solid rgba(59, 130, 246, 0.35)',
              cursor: 'pointer'
            }}
          >
            Reset search &amp; filters
          </button>
        </div>
      ) : (
        <>
          {/* Wide container (>=1024px): clean desktop table */}
          <div className="enterprise-table-view">
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '12px' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid rgba(255, 255, 255, 0.08)', color: 'var(--text-muted)', fontSize: '10px' }}>
                  <th style={{ padding: '8px 8px' }}>EMPLOYEE</th>
                  <th style={{ padding: '8px 8px' }}>CAB &amp; DRIVER</th>
                  <th style={{ padding: '8px 8px' }}>ROUTE &amp; TIME</th>
                  <th style={{ padding: '8px 8px' }}>DEVIATION</th>
                  <th style={{ padding: '8px 8px' }}>STATUS</th>
                  <th style={{ padding: '8px 6px' }} aria-label="Open details" />
                </tr>
              </thead>
              <tbody>
                {filteredRoster.map((rec) => {
                  const isSelected = selectedEmp?.id === rec.id;
                  const isAlert = rec.status === 'deviation_alert';

                  return (
                    <tr
                      key={rec.id}
                      tabIndex={0}
                      role="button"
                      aria-pressed={isSelected}
                      aria-label={`Select trip for ${rec.employeeName}, cab ${rec.cabNumber}`}
                      onClick={() => onSelectEmp(rec)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectEmp(rec);
                        }
                      }}
                      style={{
                        borderBottom: '1px solid rgba(255, 255, 255, 0.05)',
                        backgroundColor: isSelected
                          ? 'rgba(59, 130, 246, 0.12)'
                          : isAlert
                            ? 'rgba(239, 68, 68, 0.06)'
                            : 'transparent',
                        cursor: 'pointer',
                        outlineOffset: '-2px'
                      }}
                    >
                      <td style={{ padding: '10px 8px', minWidth: 0 }}>
                        <div style={{ fontWeight: 800, color: 'var(--text-primary)' }}>{rec.employeeName}</div>
                        <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                          {rec.id} · {formatDisplayValue(rec.department)}
                        </div>
                      </td>

                      <td style={{ padding: '10px 8px', minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontFamily: 'monospace', color: '#93c5fd', whiteSpace: 'nowrap' }}>{rec.cabNumber}</div>
                        <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                          {formatDisplayValue(rec.driverName)}
                        </div>
                      </td>

                      <td style={{ padding: '10px 8px', minWidth: 0 }}>
                        <div style={{ fontSize: '11px', color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '180px' }}>
                          {formatDisplayValue(rec.pickupAddress)} → {formatDisplayValue(rec.dropAddress)}
                        </div>
                        <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                          {formatDisplayValue(rec.shiftWindow)}
                        </div>
                      </td>

                      <td style={{ padding: '10px 8px', fontFamily: 'monospace', whiteSpace: 'nowrap' }}>
                        {rec.crossTrackMeters === null ? (
                          <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>Not provided</span>
                        ) : (
                          <span style={{ fontWeight: 800, color: rec.crossTrackMeters > 50 ? '#ef4444' : 'var(--safe-emerald)' }}>
                            {rec.crossTrackMeters}m
                          </span>
                        )}
                      </td>

                      <td style={{ padding: '10px 8px' }}>{renderStatusPill(rec.status)}</td>

                      <td style={{ padding: '10px 6px' }}>
                        <ChevronRight size={14} color="var(--text-muted)" />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Narrow container (<1024px): stacked cards with selected trip details directly underneath */}
          <div className="enterprise-cards-view">
            {filteredRoster.map((rec) => {
              const isSelected = selectedEmp?.id === rec.id;
              const isAlert = rec.status === 'deviation_alert';

              return (
                <div key={rec.id} className="enterprise-card-slot">
                  <button
                    type="button"
                    aria-expanded={isSelected}
                    aria-label={`Select trip for ${rec.employeeName}, cab ${rec.cabNumber}`}
                    onClick={() => onSelectEmp(rec)}
                    className={`enterprise-roster-card ${isSelected ? 'selected' : ''} ${isAlert ? 'alert' : ''}`}
                  >
                    <div className="enterprise-roster-card-top">
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: '13px', fontWeight: 800, color: 'var(--text-primary)', overflowWrap: 'anywhere' }}>
                          {rec.employeeName}
                        </div>
                        <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                          {rec.id} · {formatDisplayValue(rec.department)}
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                        {renderStatusPill(rec.status)}
                        {isSelected ? <ChevronDown size={14} color="#60a5fa" /> : <ChevronRight size={14} color="var(--text-muted)" />}
                      </div>
                    </div>

                    <div className="enterprise-roster-card-meta">
                      <div>
                        <span className="enterprise-meta-label">CAB</span>
                        <span style={{ fontFamily: 'monospace', fontWeight: 700, color: '#93c5fd' }}>{rec.cabNumber}</span>
                      </div>
                      <div>
                        <span className="enterprise-meta-label">DRIVER</span>
                        <span>{formatDisplayValue(rec.driverName)}</span>
                      </div>
                      <div>
                        <span className="enterprise-meta-label">ROUTE</span>
                        <span style={{ overflowWrap: 'anywhere' }}>
                          {formatDisplayValue(rec.pickupAddress)} → {formatDisplayValue(rec.dropAddress)}
                        </span>
                      </div>
                      <div>
                        <span className="enterprise-meta-label">TIME</span>
                        <span>{formatDisplayValue(rec.shiftWindow)}</span>
                      </div>
                    </div>
                  </button>

                  {isSelected && (
                    <div className="enterprise-inline-inspector">
                      <EnterpriseInspectorPanel
                        selectedEmp={rec}
                        onCenterMap={onCenterMap || (() => {})}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};
