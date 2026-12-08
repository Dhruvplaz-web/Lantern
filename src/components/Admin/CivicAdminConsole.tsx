import React, { useCallback, useEffect, useState } from 'react';
import { Download, RefreshCw, MapPin, Clock, Users, Image as ImageIcon } from 'lucide-react';
import { OrgConsole } from '../Org/OrgConsole';
import { accountApi, CivicReport, CivicSummary, Membership, ReportEvent, ReportStatus, STATUS_LABELS } from '../../services/accountApi';
import { isSafePhotoDataUrl } from '../../services/reportService';

/**
 * Civic Admin: a municipality's staff work through real citizen reports in their service area.
 * Status changes are saved on the server with an audit trail; closing a report stops it from
 * affecting routes. Nothing here claims that crews were dispatched or repairs were made unless
 * staff record it.
 */

const STATUS_ORDER: ReportStatus[] = ['pending', 'acknowledged', 'in_progress', 'fixed', 'not_reproducible', 'duplicate'];
const CLOSED = new Set<ReportStatus>(['fixed', 'not_reproducible', 'duplicate']);
const card: React.CSSProperties = { padding: '10px 12px', borderRadius: '10px', border: '1px solid var(--border-subtle)', backgroundColor: 'var(--surface-card)', fontSize: '12px' };
const input: React.CSSProperties = { padding: '7px', borderRadius: '6px', border: '1px solid var(--border-subtle)', backgroundColor: 'var(--surface-elevated)', color: 'var(--text-primary)', fontSize: '12px' };

function ago(ts: number | null): string {
  if (!ts) return 'unknown';
  const s = Date.now() / 1000 - ts;
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}

const CivicDashboard: React.FC<{ org: Membership }> = ({ org }) => {
  const [filter, setFilter] = useState('open');
  const [days, setDays] = useState(30);
  const [reports, setReports] = useState<CivicReport[]>([]);
  const [summary, setSummary] = useState<CivicSummary | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [list, sum] = await Promise.all([accountApi.civicReports(org.id, filter, days), accountApi.civicSummary(org.id, days)]);
      setReports(list.reports);
      setSummary(sum);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load reports.');
    } finally {
      setLoading(false);
    }
  }, [org.id, filter, days]);
  useEffect(() => { refresh(); }, [refresh]);

  const downloadCsv = async () => {
    try {
      const csv = await accountApi.civicCsv(org.id, 90);
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `lantern-reports-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Export failed.');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }} data-testid="civic-dashboard">
      {summary && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px' }}>
          <div style={card}><div style={{ color: 'var(--text-muted)' }}>Open</div><strong style={{ fontSize: '18px' }}>{summary.open}</strong></div>
          <div style={card}><div style={{ color: 'var(--text-muted)' }}>Fixed ({summary.days}d)</div><strong style={{ fontSize: '18px' }}>{summary.by_status.fixed ?? 0}</strong></div>
          <div style={card} title="Median time from report to the first status change">
            <div style={{ color: 'var(--text-muted)' }}>First response</div>
            <strong style={{ fontSize: '18px' }}>{summary.median_hours_to_first_response === null ? '—' : `${summary.median_hours_to_first_response} h`}</strong>
          </div>
        </div>
      )}

      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
        <select aria-label="Status filter" value={filter} onChange={e => setFilter(e.target.value)} style={input}>
          <option value="open">Open</option>
          <option value="closed">Closed</option>
          <option value="all">All</option>
          {STATUS_ORDER.map(s => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
        </select>
        <select aria-label="Time range" value={days} onChange={e => setDays(Number(e.target.value))} style={input}>
          <option value={7}>Last 7 days</option>
          <option value={30}>Last 30 days</option>
          <option value={90}>Last 90 days</option>
          <option value={365}>Last year</option>
        </select>
        <button type="button" className="btn-civic" onClick={refresh} aria-label="Refresh"><RefreshCw size={12} className={loading ? 'spin' : ''} /></button>
        <button type="button" className="btn-civic" onClick={downloadCsv}><Download size={12} /> CSV</button>
      </div>

      {error && <div role="alert" style={{ color: '#fecaca', fontSize: '12px' }}>{error}</div>}

      {reports.length === 0 && !loading && !error && (
        <div style={card} data-testid="civic-empty">No {filter === 'all' ? '' : filter + ' '}reports in your service area for this period.</div>
      )}

      {reports.map(r => (
        <div key={r.id} style={{ ...card, borderColor: selected === r.id ? 'var(--accent-amber)' : undefined }}>
          <button type="button" onClick={() => setSelected(selected === r.id ? null : r.id)} aria-expanded={selected === r.id}
            style={{ all: 'unset', cursor: 'pointer', display: 'block', width: '100%' }} data-testid="civic-report-row">
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
              <strong>{r.title}</strong>
              <span style={{ fontSize: '10px', fontWeight: 800, padding: '2px 6px', borderRadius: '4px', whiteSpace: 'nowrap',
                backgroundColor: CLOSED.has(r.status) ? 'rgba(16,185,129,0.15)' : r.status === 'pending' ? 'rgba(245,158,11,0.18)' : 'rgba(59,130,246,0.15)' }}>
                {STATUS_LABELS[r.status]}
              </span>
            </div>
            <div style={{ color: 'var(--text-muted)', fontSize: '11px', display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: 2 }}>
              <span><Clock size={10} /> {ago(r.reported_at)}</span>
              <span><Users size={10} /> {r.reporters_nearby} reporter{r.reporters_nearby === 1 ? '' : 's'} nearby</span>
              <span>{r.category.replace(/_/g, ' ')} · {r.urgency}</span>
              {r.has_photo && <span><ImageIcon size={10} /> photo</span>}
            </div>
          </button>
          {selected === r.id && <ReportDetail orgId={org.id} report={r} onChanged={refresh} />}
        </div>
      ))}
    </div>
  );
};

const ReportDetail: React.FC<{ orgId: string; report: CivicReport; onChanged: () => void }> = ({ orgId, report, onChanged }) => {
  const [history, setHistory] = useState<ReportEvent[]>([]);
  const [photo, setPhoto] = useState<string | null>(null);
  const [status, setStatus] = useState<ReportStatus>(report.status === 'pending' ? 'acknowledged' : report.status);
  const [note, setNote] = useState('');
  const [publicNote, setPublicNote] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    accountApi.civicReport(orgId, report.id).then(d => {
      setHistory(d.history);
      setPhoto(isSafePhotoDataUrl(d.report.photo_url) ? d.report.photo_url : null);
    }).catch(() => setMsg('Could not load the history.'));
  }, [orgId, report.id, report.status]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    try {
      await accountApi.civicSetStatus(orgId, report.id, { status, note: note.trim() || undefined, public_note: publicNote.trim() || undefined });
      setNote('');
      setPublicNote('');
      onChanged();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Could not save.');
    } finally {
      setSaving(false);
    }
  };

  const [lat, lon] = report.coordinates;
  return (
    <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: '8px' }} data-testid="civic-report-detail">
      <div style={{ color: 'var(--text-secondary)' }}>{report.description}</div>
      {photo && <img src={photo} alt="Photo attached to the report" style={{ maxWidth: '100%', maxHeight: 180, borderRadius: 6, objectFit: 'cover' }} />}
      <a href={`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=18/${lat}/${lon}`} target="_blank" rel="noopener noreferrer" style={{ fontSize: '11px', color: 'var(--haven-blue)' }}>
        <MapPin size={11} /> {lat.toFixed(5)}, {lon.toFixed(5)} (open map)
      </a>
      {report.public_note && <div style={{ fontSize: '11px' }}>Public note: <em>{report.public_note}</em></div>}

      <div>
        <strong style={{ fontSize: '11px' }}>History</strong>
        {history.length === 0 ? <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>No updates yet.</div> : history.map((h, i) => (
          <div key={i} style={{ fontSize: '11px', color: 'var(--text-secondary)', borderLeft: '2px solid var(--border-subtle)', paddingLeft: 6, marginTop: 4 }}>
            {new Date(h.created_at * 1000).toLocaleString()} · {h.display_name || h.email || 'staff'}: {STATUS_LABELS[(h.from_status || 'pending') as ReportStatus]} → <strong>{STATUS_LABELS[h.to_status as ReportStatus]}</strong>
            {h.note && <div>Note: {h.note}</div>}
            {h.public_note && <div>Public: {h.public_note}</div>}
          </div>
        ))}
      </div>

      <form onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <select aria-label="New status" value={status} onChange={e => setStatus(e.target.value as ReportStatus)} style={input}>
          {STATUS_ORDER.map(s => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
        </select>
        <textarea aria-label="Internal note" placeholder={CLOSED.has(status) ? 'Internal note (required when closing)' : 'Internal note (staff only)'}
          value={note} onChange={e => setNote(e.target.value)} maxLength={500} rows={2} style={{ ...input, resize: 'vertical' }} required={CLOSED.has(status)} />
        <input aria-label="Public note" placeholder="Public note shown on the map (optional)" value={publicNote} onChange={e => setPublicNote(e.target.value)} maxLength={280} style={input} />
        <button type="submit" disabled={saving} className="btn-civic btn-primary-amber" style={{ alignSelf: 'flex-start', padding: '7px 12px' }}>
          {saving ? 'Saving…' : 'Update status'}
        </button>
        {CLOSED.has(status) && <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>Closing a report stops it from affecting routes.</div>}
        {msg && <div role="alert" style={{ fontSize: '11px', color: '#fecaca' }}>{msg}</div>}
      </form>
    </div>
  );
};

export const CivicAdminConsole: React.FC = () => (
  <OrgConsole orgType="municipality" title="Civic Admin">
    {org => <CivicDashboard org={org} />}
  </OrgConsole>
);

export default CivicAdminConsole;
