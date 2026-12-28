import React, { useEffect, useMemo, useState } from 'react';
import { VolunteerAlert } from '../../types/routing';
import {
  ShieldCheck,
  PhoneCall,
  Navigation,
  Users,
  BellRing,
  Clock,
  MapPin,
  Plus,
  RotateCcw,
  CheckCircle2,
  ExternalLink,
} from 'lucide-react';

interface Props {
  onAcknowledgeAlert?: (alertId: string) => void;
}

const STORAGE_ALERTS_KEY = 'lantern_sahayak_alerts_v1';
const STORAGE_DUTY_KEY = 'lantern_sahayak_duty_v1';

function seedAlerts(): VolunteerAlert[] {
  const now = Date.now();
  return [
    {
      id: 'vol_sample_1',
      commuterAlias: 'Sample Drill #101',
      emergencyType: 'corridor_deviation',
      coordinates: [18.541, 73.773],
      distanceMeters: 620,
      reportedTime: now - 3 * 60000,
      status: 'active',
      nearestLandmark: 'Sus Khind area (sample)',
      responderCount: 0,
    },
    {
      id: 'vol_sample_2',
      commuterAlias: 'Sample Drill #102',
      emergencyType: 'prolonged_stall',
      coordinates: [18.571, 73.754],
      distanceMeters: 1400,
      reportedTime: now - 7 * 60000,
      status: 'responding',
      nearestLandmark: 'Wakad Bridge service lane (sample)',
      responderCount: 1,
    },
  ];
}

function loadAlerts(): VolunteerAlert[] {
  try {
    const raw = localStorage.getItem(STORAGE_ALERTS_KEY);
    if (!raw) return seedAlerts();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : seedAlerts();
  } catch {
    return seedAlerts();
  }
}

function loadDuty(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_DUTY_KEY);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

function formatAgo(reportedTime: number, nowMs: number): string {
  const secs = Math.max(0, Math.round((nowMs - reportedTime) / 1000));
  if (secs < 60) return 'just now';
  if (secs < 3600) return `${Math.floor(secs / 60)} min ago`;
  if (secs < 86400) return `${Math.floor(secs / 3600)} h ago`;
  return `${Math.floor(secs / 86400)} d ago`;
}

export const VolunteerCockpit: React.FC<Props> = ({ onAcknowledgeAlert }) => {
  const [alerts, setAlerts] = useState<VolunteerAlert[]>(() =>
    typeof window !== 'undefined' ? loadAlerts() : seedAlerts()
  );
  const [onDuty, setOnDuty] = useState<boolean>(() =>
    typeof window !== 'undefined' ? loadDuty() : true
  );
  const [filter, setFilter] = useState<'all' | 'active' | 'responding' | 'resolved'>('all');
  const [showAddForm, setShowAddForm] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [newAlias, setNewAlias] = useState('');
  const [newLandmark, setNewLandmark] = useState('');
  const [newType, setNewType] = useState<VolunteerAlert['emergencyType']>('corridor_deviation');
  const [newDistance, setNewDistance] = useState('500');

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_ALERTS_KEY, JSON.stringify(alerts));
    } catch {
      // Storage quota or restricted mode; keep in-memory state working.
    }
  }, [alerts]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_DUTY_KEY, String(onDuty));
    } catch {
      // Ignore storage failures.
    }
  }, [onDuty]);

  useEffect(() => {
    const tick = () => setNowMs(Date.now());
    const id = setInterval(tick, 30000);
    const onVis = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  const counts = useMemo(() => {
    let active = 0;
    let responding = 0;
    let resolved = 0;
    for (const a of alerts) {
      if (a.status === 'active') active++;
      else if (a.status === 'responding') responding++;
      else resolved++;
    }
    return { active, responding, resolved };
  }, [alerts]);

  const filtered = useMemo(
    () => (filter === 'all' ? alerts : alerts.filter((a) => a.status === filter)),
    [alerts, filter]
  );

  const handleAcknowledge = (id: string) => {
    setAlerts((prev) =>
      prev.map((a) =>
        a.id === id ? { ...a, status: 'responding', responderCount: a.responderCount + 1 } : a
      )
    );
    onAcknowledgeAlert?.(id);
  };

  const handleResolve = (id: string) => {
    setAlerts((prev) => prev.map((a) => (a.id === id ? { ...a, status: 'resolved' } : a)));
  };

  const handleReopen = (id: string) => {
    setAlerts((prev) => prev.map((a) => (a.id === id ? { ...a, status: 'active' } : a)));
  };

  const handleAddDrill = (e: React.FormEvent) => {
    e.preventDefault();
    const alias = newAlias.trim() || `Drill Alert #${alerts.length + 1}`;
    const landmark = newLandmark.trim() || 'Specified checkpoint (local drill)';
    const dist = Math.max(10, Math.round(Number(newDistance) || 500));
    const entry: VolunteerAlert = {
      id: `vol_drill_${Date.now()}`,
      commuterAlias: alias,
      emergencyType: newType,
      coordinates: [18.5204, 73.8567],
      distanceMeters: dist,
      reportedTime: Date.now(),
      status: 'active',
      nearestLandmark: landmark,
      responderCount: 0,
    };
    setAlerts((prev) => [entry, ...prev]);
    setNewAlias('');
    setNewLandmark('');
    setNewDistance('500');
    setShowAddForm(false);
    setFilter('all');
  };

  const handleResetSample = () => {
    setAlerts(seedAlerts());
    setFilter('all');
  };

  const inputStyle: React.CSSProperties = {
    width: '100%',
    boxSizing: 'border-box',
    padding: '7px 10px',
    borderRadius: '6px',
    border: '1px solid var(--border-subtle)',
    backgroundColor: 'var(--surface-elevated)',
    color: 'var(--text-primary)',
    fontSize: '12px',
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }} data-testid="volunteer-cockpit">
      {/* Header & Duty Toggle */}
      <div
        style={{
          backgroundColor: 'rgba(236, 72, 153, 0.08)',
          border: '1px solid rgba(236, 72, 153, 0.28)',
          borderRadius: '8px',
          padding: '12px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <ShieldCheck size={16} color="#f472b6" aria-hidden="true" />
            <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
              Suraksha Sahayak Workspace
            </span>
          </div>
          <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>
            Local Demo · saved in this browser (not live dispatch)
          </div>
        </div>

        <button
          type="button"
          onClick={() => setOnDuty((v) => !v)}
          aria-pressed={onDuty}
          style={{
            padding: '5px 10px',
            borderRadius: '9999px',
            fontSize: '10px',
            fontWeight: 700,
            cursor: 'pointer',
            border: `1px solid ${onDuty ? 'rgba(16, 185, 129, 0.45)' : 'var(--border-subtle)'}`,
            backgroundColor: onDuty ? 'rgba(16, 185, 129, 0.16)' : 'rgba(255, 255, 255, 0.04)',
            color: onDuty ? 'var(--safe-emerald)' : 'var(--text-muted)',
          }}
        >
          {onDuty ? '● ON DUTY' : '○ OFF DUTY'}
        </button>
      </div>

      {/* Live Computed Metrics */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px' }}>
        <div style={{ backgroundColor: 'var(--surface-card)', border: '1px solid var(--border-subtle)', borderRadius: '8px', padding: '8px', textAlign: 'center' }}>
          <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>ACTIVE</div>
          <div className="mono-num" style={{ fontSize: '16px', fontWeight: 800, color: counts.active > 0 ? '#f87171' : 'var(--text-primary)' }}>
            {counts.active}
          </div>
        </div>
        <div style={{ backgroundColor: 'var(--surface-card)', border: '1px solid var(--border-subtle)', borderRadius: '8px', padding: '8px', textAlign: 'center' }}>
          <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>RESPONDING</div>
          <div className="mono-num" style={{ fontSize: '16px', fontWeight: 800, color: 'var(--accent-amber)' }}>
            {counts.responding}
          </div>
        </div>
        <div style={{ backgroundColor: 'var(--surface-card)', border: '1px solid var(--border-subtle)', borderRadius: '8px', padding: '8px', textAlign: 'center' }}>
          <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>RESOLVED</div>
          <div className="mono-num" style={{ fontSize: '16px', fontWeight: 800, color: 'var(--safe-emerald)' }}>
            {counts.resolved}
          </div>
        </div>
      </div>

      {/* Action Bar: Add Drill & Reset */}
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={() => setShowAddForm((v) => !v)}
          className="btn-civic btn-primary-amber"
          style={{ flex: 1, padding: '7px 10px', fontSize: '11px', fontWeight: 700, justifyContent: 'center' }}
        >
          <Plus size={13} aria-hidden="true" /> {showAddForm ? 'Cancel' : 'Log Drill Alert'}
        </button>
        <button
          type="button"
          onClick={handleResetSample}
          className="btn-civic"
          style={{ padding: '7px 10px', fontSize: '11px' }}
          title="Restore sample drill alerts"
        >
          <RotateCcw size={12} aria-hidden="true" /> Reset
        </button>
      </div>

      {/* Inline Drill Form */}
      {showAddForm && (
        <form
          onSubmit={handleAddDrill}
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            padding: '12px',
            borderRadius: '8px',
            backgroundColor: 'var(--surface-card)',
            border: '1px solid var(--border-subtle)',
          }}
        >
          <input
            aria-label="Alert label"
            placeholder="Label (e.g. Gate 2 Drill)"
            value={newAlias}
            onChange={(e) => setNewAlias(e.target.value)}
            style={inputStyle}
          />
          <input
            aria-label="Landmark"
            placeholder="Landmark / location description"
            value={newLandmark}
            onChange={(e) => setNewLandmark(e.target.value)}
            style={inputStyle}
          />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 100px', gap: '8px' }}>
            <select
              aria-label="Alert type"
              value={newType}
              onChange={(e) => setNewType(e.target.value as VolunteerAlert['emergencyType'])}
              style={inputStyle}
            >
              <option value="corridor_deviation">Corridor Deviation</option>
              <option value="prolonged_stall">Prolonged Stall</option>
              <option value="manual_sos">Manual SOS</option>
            </select>
            <input
              aria-label="Distance meters"
              type="number"
              min={10}
              max={50000}
              value={newDistance}
              onChange={(e) => setNewDistance(e.target.value)}
              style={inputStyle}
              placeholder="m"
            />
          </div>
          <button type="submit" className="btn-civic btn-primary-amber" style={{ padding: '7px 12px', fontSize: '11px', fontWeight: 700, justifyContent: 'center' }}>
            Add Local Alert
          </button>
        </form>
      )}

      {/* Filter Tabs */}
      <div role="group" aria-label="Filter alerts by status" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '4px' }}>
        {(['all', 'active', 'responding', 'resolved'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            aria-pressed={filter === tab}
            onClick={() => setFilter(tab)}
            style={{
              padding: '6px 4px',
              fontSize: '10px',
              fontWeight: 700,
              borderRadius: '6px',
              cursor: 'pointer',
              border: `1px solid ${filter === tab ? '#ec4899' : 'var(--border-subtle)'}`,
              backgroundColor: filter === tab ? 'rgba(236, 72, 153, 0.18)' : 'transparent',
              color: filter === tab ? '#fbcfe8' : 'var(--text-muted)',
              textTransform: 'capitalize',
            }}
          >
            {tab}
          </button>
        ))}
      </div>

      {/* Alert Feed */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
            Local Alert Queue
          </span>
          <span style={{ fontSize: '10px', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <BellRing size={11} aria-hidden="true" /> {filtered.length} shown
          </span>
        </div>

        {filtered.length === 0 ? (
          <div style={{ padding: '16px', textAlign: 'center', fontSize: '12px', color: 'var(--text-muted)', border: '1px dashed var(--border-subtle)', borderRadius: '8px' }}>
            No {filter === 'all' ? '' : `${filter} `}alerts in this local queue.
          </div>
        ) : (
          filtered.map((alert) => {
            const [lat, lon] = alert.coordinates;
            const isResolved = alert.status === 'resolved';
            const isResponding = alert.status === 'responding';
            const badgeColor = isResolved ? 'var(--safe-emerald)' : isResponding ? 'var(--accent-amber)' : '#f87171';
            const borderColor = isResolved ? 'rgba(16, 185, 129, 0.35)' : isResponding ? 'rgba(245, 158, 11, 0.35)' : 'rgba(239, 68, 68, 0.45)';
            const typeLabel =
              alert.emergencyType === 'corridor_deviation'
                ? 'Corridor Deviation'
                : alert.emergencyType === 'prolonged_stall'
                ? 'Prolonged Stall'
                : 'Manual SOS';

            return (
              <div
                key={alert.id}
                style={{
                  backgroundColor: 'var(--surface-card)',
                  border: `1px solid ${borderColor}`,
                  borderRadius: '8px',
                  padding: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                  <div style={{ minWidth: 0 }}>
                    <span
                      style={{
                        fontSize: '9px',
                        fontWeight: 700,
                        backgroundColor: 'rgba(255, 255, 255, 0.06)',
                        color: badgeColor,
                        padding: '2px 6px',
                        borderRadius: '4px',
                        textTransform: 'uppercase',
                      }}
                    >
                      {typeLabel} · {alert.status}
                    </span>
                    <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)', marginTop: '4px' }}>
                      {alert.commuterAlias}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right', flexShrink: 0 }}>
                    <div className="mono-num" style={{ fontSize: '12px', fontWeight: 800, color: 'var(--accent-amber)' }}>
                      {alert.distanceMeters}m
                    </div>
                    <div style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '3px', justifyContent: 'flex-end' }}>
                      <Clock size={10} aria-hidden="true" /> {formatAgo(alert.reportedTime, nowMs)}
                    </div>
                  </div>
                </div>

                <div style={{ fontSize: '11px', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '4px', minWidth: 0 }}>
                    <MapPin size={12} color="var(--accent-amber)" style={{ flexShrink: 0 }} aria-hidden="true" />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{alert.nearestLandmark}</span>
                  </span>
                  <a
                    href={`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=17/${lat}/${lon}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ fontSize: '10px', color: 'var(--haven-blue)', display: 'inline-flex', alignItems: 'center', gap: '3px', flexShrink: 0 }}
                  >
                    Map <ExternalLink size={10} aria-hidden="true" />
                  </a>
                </div>

                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {alert.status === 'active' && (
                    <button
                      type="button"
                      onClick={() => handleAcknowledge(alert.id)}
                      className="btn-civic btn-primary-amber"
                      style={{ flex: 1, padding: '7px 10px', fontSize: '11px', fontWeight: 700, justifyContent: 'center' }}
                    >
                      <Navigation size={12} aria-hidden="true" /> Acknowledge
                    </button>
                  )}
                  {alert.status === 'responding' && (
                    <button
                      type="button"
                      onClick={() => handleResolve(alert.id)}
                      className="btn-civic"
                      style={{ flex: 1, padding: '7px 10px', fontSize: '11px', fontWeight: 700, color: 'var(--safe-emerald)', borderColor: 'rgba(16, 185, 129, 0.4)', justifyContent: 'center' }}
                    >
                      <CheckCircle2 size={12} aria-hidden="true" /> Mark Resolved ({alert.responderCount})
                    </button>
                  )}
                  {alert.status === 'resolved' && (
                    <button
                      type="button"
                      onClick={() => handleReopen(alert.id)}
                      className="btn-civic"
                      style={{ flex: 1, padding: '7px 10px', fontSize: '11px', justifyContent: 'center' }}
                    >
                      Reopen
                    </button>
                  )}
                  <a
                    href="tel:112"
                    className="btn-civic btn-danger-crimson"
                    style={{ padding: '7px 10px', fontSize: '11px', textDecoration: 'none' }}
                    aria-label="Call emergency 112"
                    title="Call Emergency 112"
                  >
                    <PhoneCall size={12} aria-hidden="true" /> 112
                  </a>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Honest Emergency Helplines */}
      <div
        style={{
          backgroundColor: 'var(--surface-elevated)',
          border: '1px solid var(--border-subtle)',
          borderRadius: '8px',
          padding: '10px 12px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
          <Users size={15} color="var(--safe-emerald)" style={{ flexShrink: 0 }} aria-hidden="true" />
          <div>
            <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-primary)' }}>
              Direct Emergency Helplines
            </div>
            <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
              Women Helpline 181 / 1091 · Emergency 112
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: '6px' }}>
          <a href="tel:181" className="btn-civic" style={{ padding: '5px 8px', fontSize: '11px', color: 'var(--safe-emerald)', textDecoration: 'none', borderColor: 'rgba(16, 185, 129, 0.4)' }}>
            181
          </a>
          <a href="tel:1091" className="btn-civic" style={{ padding: '5px 8px', fontSize: '11px', color: 'var(--safe-emerald)', textDecoration: 'none', borderColor: 'rgba(16, 185, 129, 0.4)' }}>
            1091
          </a>
        </div>
      </div>
    </div>
  );
};
