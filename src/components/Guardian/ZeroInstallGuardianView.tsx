import React, { useEffect, useRef, useState } from 'react';
import type * as LeafletNS from 'leaflet';
import { ArrowLeft, PhoneCall, AlertTriangle, MapPin, Clock, BatteryMedium, BatteryLow, Wifi, WifiOff, CheckCircle, Bell } from 'lucide-react';
import { apiUrl } from '../../config/apiBase';
import { parseTrackingHash } from '../../services/locationShareService';
import { getStreetTileSources } from '../../config/mapTiles';
import { initiateDirectCall } from '../../services/directActionService';
import { enableGuardianAlerts, AlertMode } from '../../services/guardianPush';
import { useSafetyText, getSafetyLanguage } from '../../i18n/safetyText';
import { safeVibrate } from '../../utils/haptics';

/**
 * Guardian live tracking page (no install, no account): opened from a link like
 *   /?mode=track#<shareId>.<viewKey>
 * Polls the server every 10 s. Always shows how old the last position is, and never shows a
 * position for a share that was stopped or has expired, with one exception: when the person set a
 * reach-by time and did not confirm arriving ("missed"), the last position stays visible.
 */

interface Props {
  onExitTracking?: () => void;
  /** Optional override for tests; defaults to window.location.hash. */
  hash?: string;
}

interface ShareView {
  status: 'active' | 'stopped' | 'expired' | 'arrived' | 'missed';
  display_name: string;
  started_at: number;
  expires_at: number;
  server_time: number;
  expected_by?: number | null;
  overdue?: boolean;
  overdue_seconds?: number;
  arrived_at?: number | null;
  sos?: boolean;
  route_name?: string | null;
  battery?: number | null;
  last?: { lat: number; lon: number; accuracy_m: number | null; at: number } | null;
  trail?: [number, number, number][];
  guardian_responding_at?: number | null;
  guardian_responding_label?: string | null;
}

const POLL_MS = 10_000;

export function isUsableAccuracyMeters(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value < 5000;
}

export function describeAge(seconds: number, lang: 'en' | 'hi' | 'mr' = 'en'): string {
  const s = Math.round(seconds), m = Math.round(seconds / 60), h = Math.floor(seconds / 3600), hm = Math.round((seconds % 3600) / 60);
  if (lang === 'hi') {
    if (seconds < 15) return 'अभी';
    if (seconds < 90) return `${s} सेकंड पहले`;
    if (seconds < 3600) return `${m} मिनट पहले`;
    return `${h} घंटे ${hm} मिनट पहले`;
  }
  if (lang === 'mr') {
    if (seconds < 15) return 'आत्ताच';
    if (seconds < 90) return `${s} सेकंदांपूर्वी`;
    if (seconds < 3600) return `${m} मिनिटांपूर्वी`;
    return `${h} तास ${hm} मिनिटांपूर्वी`;
  }
  if (seconds < 15) return 'just now';
  if (seconds < 90) return `${s} seconds ago`;
  if (seconds < 3600) return `${m} min ago`;
  return `${h} h ${hm} min ago`;
}

export const ZeroInstallGuardianView: React.FC<Props> = ({ onExitTracking, hash }) => {
  const link = parseTrackingHash(hash ?? (typeof window !== 'undefined' ? window.location.hash : ''));
  const [view, setView] = useState<ShareView | null>(null);
  const [fetchedAt, setFetchedAt] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(link ? null : 'This tracking link is incomplete. Ask the person to send the link again.');
  const [connection, setConnection] = useState<'ok' | 'retrying'>('ok');
  const [now, setNow] = useState(Date.now());
  const mapEl = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LeafletNS.Map | null>(null);
  const layersRef = useRef<LeafletNS.LayerGroup | null>(null);
  const leafletRef = useRef<typeof LeafletNS | null>(null);
  const [mapReady, setMapReady] = useState(0);
  const centeredOnce = useRef(false);
  const [alertMode, setAlertMode] = useState<AlertMode | null>(null);
  const [respondingBusy, setRespondingBusy] = useState(false);
  const [respondingError, setRespondingError] = useState<string | null>(null);
  const [respondingAt, setRespondingAt] = useState<number | null>(null);
  const t = useSafetyText();
  const alertsOn = alertMode === 'push' || alertMode === 'page_open';
  const alerted = useRef<{ overdue: boolean; sos: boolean }>({ overdue: false, sos: false });

  // Poll the share
  useEffect(() => {
    if (!link) return;
    const url = apiUrl(`/api/live-share/${encodeURIComponent(link.shareId)}`);
    if (!url) {
      setLoadError('Live tracking needs the Surakshit Path server, which is not configured for this site.');
      return;
    }
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let controller: AbortController | null = null;
    const poll = async () => {
      controller = new AbortController();
      try {
        const res = await fetch(url, {
          headers: { 'X-View-Key': link.viewKey, Accept: 'application/json' },
          cache: 'no-store',
          signal: controller.signal,
        });
        if (res.status === 404) {
          setLoadError('This tracking link is not valid, or the share was deleted.');
          return; // stop polling
        }
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as ShareView;
        if (stopped) return;
        setView(data);
        setFetchedAt(Date.now());
        setLoadError(null);
        setConnection('ok');
        if (data.status !== 'active') return; // ended: stop polling
      } catch {
        if (!stopped) setConnection('retrying');
      }
      if (!stopped) timer = setTimeout(poll, POLL_MS);
    };
    poll();
    return () => {
      stopped = true;
      controller?.abort();
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link?.shareId, link?.viewKey]);

  // Alert the guardian when the trip turns late or SOS is pressed (while this page is open).
  useEffect(() => {
    if (!view) return;
    const name = view.display_name;
    const fire = (title: string, body: string) => {
      safeVibrate([300, 150, 300]);
      if (alertsOn && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
          new Notification(title, { body, tag: `lantern-${link?.shareId}`, requireInteraction: true });
        } catch {
          // some browsers only allow notifications from a service worker
        }
      }
    };
    if (view.overdue && !alerted.current.overdue) {
      alerted.current.overdue = true;
      fire(`${name} has not confirmed arriving`, 'Open Surakshit Path to see their last position and call them.');
    }
    if (!view.overdue) alerted.current.overdue = false;
    if (view.sos && !alerted.current.sos) {
      alerted.current.sos = true;
      fire(`${name} pressed SOS`, 'Call them now. If you cannot reach them, call 112.');
    }
    if (!view.sos) alerted.current.sos = false;
    const base = view ? `${view.display_name}'s trip · Surakshit Path` : 'Surakshit Path';
    document.title = view.sos ? `🆘 SOS · ${base}` : view.overdue ? `⚠️ Late · ${base}` : view.status === 'arrived' ? `✅ Arrived · ${base}` : base;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view?.overdue, view?.sos, view?.status, alertsOn]);

  const enableAlerts = async () => {
    if (!link) return;
    setAlertMode(await enableGuardianAlerts(link.shareId, link.viewKey, window.location.href));
  };

  const handleImResponding = async () => {
    if (!link || respondingBusy) return;
    setRespondingBusy(true);
    setRespondingError(null);
    const url = apiUrl(`/api/live-share/${encodeURIComponent(link.shareId)}/respond`);
    if (!url) {
      setRespondingError('Could not reach the Surakshit Path server.');
      setRespondingBusy(false);
      return;
    }
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-View-Key': link.viewKey },
        body: JSON.stringify({ label: 'Guardian' }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setRespondingError(body?.detail || 'Could not send your reply. Try again.');
        return;
      }
      const data = await res.json() as { responding_at?: number };
      setRespondingAt(typeof data.responding_at === 'number' ? data.responding_at : Date.now() / 1000);
    } catch {
      setRespondingError('No connection. Your reply was not sent.');
    } finally {
      setRespondingBusy(false);
    }
  };

  // Clock for "x min ago"
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(t);
  }, []);

  // Map (created only while there is a position to show, so it never initialises in a hidden box)
  const isActive = view?.status === 'active' || (view?.status === 'missed' && Boolean(view.last));
  useEffect(() => {
    if (!isActive || !mapEl.current || mapRef.current) return;
    let cancelled = false;
    let created: LeafletNS.Map | null = null;
    import('leaflet').then(mod => {
      const L = (mod as any).default ?? mod;
      if (cancelled || !mapEl.current) return;
      leafletRef.current = L;
      const map = L.map(mapEl.current, { zoomControl: true, attributionControl: true }).setView([22.5, 79], 5);
      const src = getStreetTileSources()[0];
      L.tileLayer(src.url, { attribution: src.attribution, maxZoom: src.maxZoom }).addTo(map);
      layersRef.current = L.layerGroup().addTo(map);
      mapRef.current = map;
      created = map;
      setTimeout(() => map.invalidateSize(), 50);
      setMapReady(n => n + 1);
    });
    return () => {
      cancelled = true;
      created?.remove();
      mapRef.current = null;
      layersRef.current = null;
      centeredOnce.current = false;
    };
  }, [isActive]);

  useEffect(() => {
    const map = mapRef.current;
    const group = layersRef.current;
    const L = leafletRef.current;
    if (!map || !group || !L) return;
    group.clearLayers();
    if (!view || !isActive || !view.last) return;
    const pos: [number, number] = [view.last.lat, view.last.lon];
    if (view.trail && view.trail.length > 1) {
      L.polyline(view.trail.map(p => [p[0], p[1]] as [number, number]), { color: '#60a5fa', weight: 3, opacity: 0.7 }).addTo(group);
    }
    if (isUsableAccuracyMeters(view.last.accuracy_m)) {
      L.circle(pos, {
        radius: view.last.accuracy_m,
        color: '#3b82f6',
        weight: 1.5,
        dashArray: '4 4',
        fillColor: '#3b82f6',
        fillOpacity: 0.14,
      }).addTo(group);
    }
    L.circleMarker(pos, { radius: 9, color: '#fff', weight: 2, fillColor: view.sos ? '#ef4444' : '#2563eb', fillOpacity: 1 }).addTo(group);
    if (!centeredOnce.current) {
      map.setView(pos, 16);
      centeredOnce.current = true;
    }
  }, [view, isActive, mapReady]);

  // Age from the server's own clock (immune to a wrong clock on either phone)
  const ageSec = view?.last ? Math.max(0, (view.server_time - view.last.at) + (now - fetchedAt) / 1000) : null;
  const stale = ageSec !== null && ageSec > 120;
  const mapsLink = view?.last ? `https://www.google.com/maps?q=${view.last.lat.toFixed(6)},${view.last.lon.toFixed(6)}` : null;
  const time = (sec: number) => new Date(sec * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const lateMin = view?.overdue_seconds ? Math.max(1, Math.round(view.overdue_seconds / 60 + (now - fetchedAt) / 60000)) : 0;

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 9999, backgroundColor: 'rgba(9, 13, 20, 0.98)', display: 'flex', flexDirection: 'column', overflowY: 'auto', padding: '16px', color: 'var(--text-primary)' }}>
      <div style={{ maxWidth: '760px', width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', paddingBottom: '10px', borderBottom: '1px solid var(--border-subtle)' }}>
          {onExitTracking && (
            <button type="button" onClick={onExitTracking} className="btn-civic" style={{ padding: '6px 10px' }}>
              <ArrowLeft size={14} /> <span>{t.back}</span>
            </button>
          )}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: '15px', fontWeight: 800 }}>
              {view ? t.trip(view.display_name) : 'Surakshit Path'}
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '6px' }}>
              {connection === 'ok' ? <Wifi size={11} /> : <WifiOff size={11} color="var(--accent-amber)" />}
              <span>{connection === 'ok' ? t.updatesEvery : t.retrying}</span>
            </div>
          </div>
        </div>

        {loadError && (
          <div role="alert" data-testid="guardian-error" style={{ padding: '16px', borderRadius: '12px', border: '1px solid var(--accent-amber)', backgroundColor: 'rgba(245, 158, 11, 0.12)', fontSize: '13px' }}>
            {loadError}
          </div>
        )}

        {view?.status === 'active' && view.sos && (
          <div role="alert" data-testid="guardian-sos" style={{ padding: '14px 16px', borderRadius: '12px', backgroundColor: 'rgba(239, 68, 68, 0.2)', border: '2px solid #ef4444', fontSize: '14px', fontWeight: 800, display: 'flex', gap: '10px', alignItems: 'center' }}>
            <AlertTriangle size={20} color="#ef4444" />
            <span>{t.sosBanner(view.display_name)}</span>
          </div>
        )}

        {view?.overdue && (
          <div role="alert" data-testid="guardian-overdue" style={{ padding: '14px 16px', borderRadius: '12px', backgroundColor: 'rgba(245, 158, 11, 0.18)', border: '2px solid #f59e0b', fontSize: '14px', fontWeight: 800, display: 'flex', gap: '10px', alignItems: 'flex-start' }}>
            <AlertTriangle size={20} color="#f59e0b" style={{ flexShrink: 0 }} />
            <span>
              {t.notConfirmed(view.display_name, view.expected_by ? time(view.expected_by) : '', lateMin)}
              {view.status === 'missed' ? t.endedWithoutConfirm : ''}
              {t.callThem}
            </span>
          </div>
        )}

        {view?.status === 'arrived' && (
          <div role="status" data-testid="guardian-arrived" style={{ padding: '16px', borderRadius: '12px', border: '1px solid #10b981', backgroundColor: 'rgba(16,185,129,0.14)', fontSize: '14px', fontWeight: 700, display: 'flex', gap: '10px', alignItems: 'center' }}>
            <CheckCircle size={20} color="#10b981" />
            <span>{t.arrivedAt(view.display_name, view.arrived_at ? time(view.arrived_at) : null)}</span>
          </div>
        )}

        {view && (view.status === 'stopped' || view.status === 'expired') && (
          <div data-testid="guardian-ended" style={{ padding: '16px', borderRadius: '12px', border: '1px solid var(--border-subtle)', backgroundColor: 'var(--surface-card)', fontSize: '13px' }}>
            {view.status === 'stopped' ? t.stopped(view.display_name) : t.expired}{t.noLongerAvailable}
          </div>
        )}

        {view?.status === 'active' && typeof Notification !== 'undefined' && alertMode === null && (
          <button type="button" onClick={enableAlerts} className="btn-civic" data-testid="guardian-enable-alerts" style={{ padding: '10px', justifyContent: 'center', fontWeight: 700 }}>
            <Bell size={14} /> {t.alertMe(view.display_name, Boolean(view.expected_by))}
          </button>
        )}
        {view?.status === 'active' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <button
              type="button"
              onClick={handleImResponding}
              disabled={respondingBusy}
              className="btn-civic"
              data-testid="guardian-responding-btn"
              style={{
                padding: '12px',
                justifyContent: 'center',
                fontWeight: 800,
                backgroundColor: view.sos ? 'rgba(16, 185, 129, 0.22)' : undefined,
                borderColor: '#10b981',
                color: '#6ee7b7',
              }}
            >
              <CheckCircle size={15} /> {respondingBusy ? 'Sending reply…' : "I'm responding"}
            </button>
            {(respondingAt || view.guardian_responding_at) && (
              <div role="status" data-testid="guardian-responding-status" style={{ fontSize: '12px', color: '#6ee7b7' }}>
                You marked that you&apos;re responding ({time((respondingAt ?? view.guardian_responding_at) as number)}).
              </div>
            )}
            {respondingError && (
              <div role="alert" style={{ fontSize: '12px', color: '#fca5a5' }}>
                {respondingError}
              </div>
            )}
          </div>
        )}
        {alertMode && (
          <div data-testid="guardian-alert-mode" style={{ fontSize: '12px', color: alertMode === 'unavailable' ? '#fde68a' : 'var(--text-secondary)' }}>
            {alertMode === 'push' ? t.alertsPush : alertMode === 'page_open' ? t.alertsOpen : t.alertsBlocked}
          </div>
        )}

        {isActive && view && (
          <>
            <div data-testid="guardian-status" style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', fontSize: '12px' }}>
              <span className="btn-civic" style={{ padding: '6px 10px', cursor: 'default', borderColor: stale ? 'var(--accent-amber)' : undefined }}>
                <Clock size={12} /> {view.last && ageSec !== null ? t.lastPosition(describeAge(ageSec, getSafetyLanguage())) : t.waitingFirst}
              </span>
              {isUsableAccuracyMeters(view.last?.accuracy_m) ? (
                <span className="btn-civic" data-testid="guardian-accuracy" style={{ padding: '6px 10px', cursor: 'default' }}><MapPin size={12} /> ±{Math.round(view.last.accuracy_m)} m</span>
              ) : null}
              {typeof view.battery === 'number' && (
                <span className="btn-civic" data-testid="guardian-battery" style={{ padding: '6px 10px', cursor: 'default', borderColor: view.battery <= 15 ? 'var(--accent-amber)' : undefined, color: view.battery <= 15 ? '#fde68a' : undefined }}>
                  {view.battery <= 15 ? <BatteryLow size={12} /> : <BatteryMedium size={12} />} {view.battery}%{view.battery <= 15 ? t.batteryLow : ''}
                </span>
              )}
              {view.expected_by && view.status === 'active' && (
                <span className="btn-civic" style={{ padding: '6px 10px', cursor: 'default' }}>{t.reachBy(time(view.expected_by))}</span>
              )}
              {view.status === 'active' && (
                <span className="btn-civic" style={{ padding: '6px 10px', cursor: 'default' }}>
                  {t.sharingUntil(new Date(view.expires_at * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}
                </span>
              )}
            </div>
            {stale && (
              <div data-testid="guardian-stale" style={{ fontSize: '12px', color: '#fde68a' }}>
                {t.stale}
              </div>
            )}
          </>
        )}

        <div ref={mapEl} data-testid="guardian-map" style={{ height: isActive ? '55vh' : 0, minHeight: isActive ? '280px' : 0, borderRadius: '12px', overflow: 'hidden', border: isActive ? '1px solid var(--border-subtle)' : 'none' }} />

        <div style={{ display: 'grid', gridTemplateColumns: mapsLink ? '1fr 1fr' : '1fr', gap: '10px' }}>
          {mapsLink && (
            <a href={mapsLink} target="_blank" rel="noopener noreferrer" className="btn-civic btn-primary-amber" style={{ padding: '12px', justifyContent: 'center', textDecoration: 'none', fontWeight: 800 }}>
              <MapPin size={15} /> {t.openInMaps}
            </a>
          )}
          <button type="button" onClick={() => initiateDirectCall('112', 'National Emergency (112)')} className="btn-civic btn-danger-crimson" style={{ padding: '12px', justifyContent: 'center', fontWeight: 800 }}>
            <PhoneCall size={15} /> {t.call112}
          </button>
        </div>

        <div style={{ fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
          {t.guardianFooter}
        </div>
      </div>
    </div>
  );
};

export default ZeroInstallGuardianView;
