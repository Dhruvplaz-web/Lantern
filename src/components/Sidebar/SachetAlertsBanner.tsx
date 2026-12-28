import React, { useEffect, useState } from 'react';
import { AlertTriangle, ChevronDown, ExternalLink, RefreshCw } from 'lucide-react';
import { apiUrl } from '../../config/apiBase';

interface SachetAlert {
  id: string;
  title: string;
  severity: string;
  summary: string;
  published_at?: string;
  expires_at?: string;
  link?: string | null;
}

interface SachetResponse {
  available: boolean;
  stale?: boolean;
  state: string;
  count: number;
  alerts: SachetAlert[];
  official_url?: string;
  notice?: string;
}

interface Props {
  originCoords: [number, number] | null;
}

function inferStateSlug(coords: [number, number] | null): string {
  if (!coords) return 'india';
  const [lat, lon] = coords;
  // Approximate Maharashtra bounding box; fallback to nationwide feed outside it.
  if (lat >= 15.6 && lat <= 22.1 && lon >= 72.6 && lon <= 80.9) return 'maharashtra';
  if (lat >= 28.4 && lat <= 28.9 && lon >= 76.8 && lon <= 77.4) return 'delhi';
  return 'india';
}

export const SachetAlertsBanner: React.FC<Props> = ({ originCoords }) => {
  const [data, setData] = useState<SachetResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [retryTick, setRetryTick] = useState(0);

  const stateSlug = inferStateSlug(originCoords);

  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);

    const url = apiUrl(`/api/alerts/sachet?state=${encodeURIComponent(stateSlug)}`);
    if (!url) {
      setData(null);
      setFailed(true);
      return;
    }

    fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.json()) as SachetResponse;
      })
      .then((json) => {
        if (!controller.signal.aborted) {
          setData(json);
          setFailed(!json.available);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted && err?.name !== 'AbortError') {
          setData(null);
          setFailed(true);
        }
      });

    return () => controller.abort();
  }, [stateSlug, retryTick]);

  const officialUrl = data?.official_url || 'https://sachet.ndma.gov.in/';
  const labelState = stateSlug === 'india' ? 'India' : stateSlug.charAt(0).toUpperCase() + stateSlug.slice(1);

  if (!data && !failed) return null;

  if (failed || (data && !data.available)) {
    return (
      <div
        data-testid="sachet-alerts-unavailable"
        role="status"
        style={{
          padding: '8px 10px',
          borderRadius: '8px',
          backgroundColor: 'rgba(148, 163, 184, 0.12)',
          border: '1px solid rgba(148, 163, 184, 0.35)',
          color: 'var(--text-secondary)',
          fontSize: '10px',
          lineHeight: 1.35,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
        }}
      >
        <div style={{ minWidth: 0 }}>
          <strong>Official alerts unavailable:</strong> NDMA SACHET could not be reached. Status is unknown (not all-clear).{' '}
          <a
            href={officialUrl}
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: 'var(--accent-amber)', textDecoration: 'underline', fontWeight: 700 }}
          >
            Check sachet.ndma.gov.in
          </a>
        </div>
        <button
          type="button"
          onClick={() => setRetryTick((t) => t + 1)}
          aria-label="Retry loading NDMA alerts"
          style={{
            background: 'transparent',
            border: '1px solid var(--border-subtle)',
            color: 'var(--text-primary)',
            borderRadius: '6px',
            padding: '4px 6px',
            cursor: 'pointer',
            flexShrink: 0,
            display: 'flex',
            alignItems: 'center',
          }}
        >
          <RefreshCw size={12} />
        </button>
      </div>
    );
  }

  const alerts = data?.alerts || [];
  if (alerts.length === 0) {
    return (
      <div
        data-testid="sachet-alerts-empty"
        style={{
          padding: '6px 10px',
          borderRadius: '8px',
          backgroundColor: 'rgba(15, 23, 42, 0.55)',
          border: '1px solid var(--border-subtle)',
          color: 'var(--text-muted)',
          fontSize: '10px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
        }}
      >
        <span>NDMA SACHET ({labelState}): 0 active alerts listed. Not a guarantee of safety.</span>
        <a
          href={officialUrl}
          target="_blank"
          rel="noopener noreferrer"
          style={{ color: 'var(--haven-blue)', display: 'inline-flex', alignItems: 'center', gap: '3px', flexShrink: 0, textDecoration: 'none', fontWeight: 600 }}
        >
          Portal <ExternalLink size={10} />
        </a>
      </div>
    );
  }

  return (
    <div
      data-testid="sachet-alerts-banner"
      style={{
        borderRadius: '8px',
        backgroundColor: 'rgba(245, 158, 11, 0.12)',
        border: '1px solid rgba(245, 158, 11, 0.45)',
        overflow: 'hidden',
      }}
    >
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((e) => !e)}
        style={{
          width: '100%',
          background: 'transparent',
          border: 'none',
          padding: '8px 10px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          cursor: 'pointer',
          color: '#fde68a',
          fontSize: '11px',
          fontWeight: 700,
          textAlign: 'left',
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
          <AlertTriangle size={13} color="var(--accent-amber)" style={{ flexShrink: 0 }} />
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            NDMA SACHET ({labelState}): {alerts.length} active alert{alerts.length === 1 ? '' : 's'}
          </span>
        </span>
        <ChevronDown
          size={13}
          style={{ transform: expanded ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s ease', flexShrink: 0 }}
        />
      </button>

      {expanded && (
        <div style={{ padding: '0 10px 8px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {alerts.slice(0, 5).map((a) => (
            <div
              key={a.id}
              style={{
                padding: '6px 8px',
                borderRadius: '6px',
                backgroundColor: 'rgba(15, 23, 42, 0.65)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                fontSize: '10px',
                color: 'var(--text-secondary)',
                lineHeight: 1.35,
              }}
            >
              <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                {a.title}
                {a.severity ? (
                  <span style={{ marginLeft: '6px', color: 'var(--accent-amber)', textTransform: 'uppercase', fontSize: '9px' }}>
                    {a.severity}
                  </span>
                ) : null}
              </div>
              {a.summary && <div style={{ marginTop: '2px' }}>{a.summary.slice(0, 180)}</div>}
            </div>
          ))}
          <a
            href={officialUrl}
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: 'var(--accent-amber)', fontSize: '10px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '4px', textDecoration: 'underline' }}
          >
            View all official alerts on sachet.ndma.gov.in <ExternalLink size={10} />
          </a>
        </div>
      )}
    </div>
  );
};

export default SachetAlertsBanner;
