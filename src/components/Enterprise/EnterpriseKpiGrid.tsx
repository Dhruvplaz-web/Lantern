import React from 'react';
import { Car, Clock, AlertTriangle, ShieldCheck } from 'lucide-react';
import { FleetKpiMetrics } from './enterpriseCsv';

interface Props {
  kpis: FleetKpiMetrics;
}

export const EnterpriseKpiGrid: React.FC<Props> = ({ kpis }) => {
  return (
    <div className="enterprise-kpi-grid">
      <div
        style={{
          backgroundColor: 'var(--surface-elevated, #16181f)',
          padding: '14px',
          borderRadius: '10px',
          border: '1px solid rgba(255, 255, 255, 0.08)'
        }}
      >
        <div style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Car size={13} />
          <span>ROSTER CABS</span>
        </div>
        <div style={{ fontSize: '22px', fontWeight: 800, marginTop: '6px', fontFamily: 'monospace' }}>
          {kpis.totalEmployees}{' '}
          <span style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 500 }}>
            {kpis.totalEmployees === 1 ? 'cab' : 'cabs'}
          </span>
        </div>
        <div style={{ fontSize: '10px', color: 'var(--text-secondary)', marginTop: '4px' }}>
          {kpis.vendorSummary}
        </div>
      </div>

      <div
        style={{
          backgroundColor: 'var(--surface-elevated, #16181f)',
          padding: '14px',
          borderRadius: '10px',
          border: '1px solid rgba(255, 255, 255, 0.08)'
        }}
      >
        <div style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Clock size={13} />
          <span>IN TRANSIT</span>
        </div>
        <div style={{ fontSize: '22px', fontWeight: 800, marginTop: '6px', fontFamily: 'monospace', color: '#60a5fa' }}>
          {kpis.inTransitCount}
        </div>
        <div style={{ fontSize: '10px', color: 'var(--text-secondary)', marginTop: '4px' }}>
          {kpis.withCoordinatesCount} of {kpis.totalEmployees} rows with coordinates · {kpis.arrivedCount} arrived
        </div>
      </div>

      <div
        style={{
          backgroundColor: 'var(--surface-elevated, #16181f)',
          padding: '14px',
          borderRadius: '10px',
          border: '1px solid rgba(255, 255, 255, 0.08)'
        }}
      >
        <div style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <AlertTriangle size={13} color={kpis.alertCount > 0 ? '#ef4444' : 'var(--text-muted)'} />
          <span style={{ color: kpis.alertCount > 0 ? '#ef4444' : 'var(--text-muted)' }}>DEVIATION ALERTS</span>
        </div>
        <div
          style={{
            fontSize: '22px',
            fontWeight: 800,
            marginTop: '6px',
            fontFamily: 'monospace',
            color: kpis.alertCount > 0 ? '#ef4444' : 'var(--safe-emerald)'
          }}
        >
          {kpis.alertCount}
        </div>
        <div style={{ fontSize: '10px', color: kpis.alertCount > 0 ? '#f87171' : 'var(--text-secondary)', marginTop: '4px' }}>
          {kpis.alertCount > 0
            ? `${kpis.alertCount} row${kpis.alertCount === 1 ? '' : 's'} flagged (>85m)`
            : 'Zero flagged rows'}
        </div>
      </div>

      <div
        style={{
          backgroundColor: 'var(--surface-elevated, #16181f)',
          padding: '14px',
          borderRadius: '10px',
          border: '1px solid rgba(255, 255, 255, 0.08)'
        }}
      >
        <div style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <ShieldCheck size={13} color="var(--safe-emerald)" />
          <span>ON-ROUTE SHARE</span>
        </div>
        <div style={{ fontSize: '22px', fontWeight: 800, marginTop: '6px', fontFamily: 'monospace', color: 'var(--safe-emerald)' }}>
          {kpis.onRoutePercent}%
        </div>
        <div style={{ fontSize: '10px', color: 'var(--text-secondary)', marginTop: '4px' }}>
          {kpis.escortRecordedCount} of {kpis.totalEmployees} rows marked with escort
        </div>
      </div>
    </div>
  );
};
