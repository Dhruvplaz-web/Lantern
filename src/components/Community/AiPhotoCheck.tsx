import React, { useEffect, useState } from 'react';
import { Sparkles, Loader2 } from 'lucide-react';
import { apiUrl } from '../../config/apiBase';

/**
 * Optional, consent-based AI check of a report photo (server-side Google Gemini).
 * Hidden entirely when the server has no AI key. Never runs without the box being ticked,
 * re-asks for every new photo, and is advisory only (no effect on quorum or routing).
 */

interface Props {
  photo: string;
  category: string;
  description: string;
}

interface Assessment {
  matches_report: boolean | null;
  lighting: 'dark' | 'dim' | 'lit' | 'unclear';
  visible_issue: string;
  confidence: number;
}

let statusCache: Promise<boolean> | null = null;

function fetchAvailable(): Promise<boolean> {
  const url = apiUrl('/api/reports/assess/status');
  if (!url) return Promise.resolve(false);
  if (!statusCache) {
    statusCache = fetch(url)
      .then(r => (r.ok ? r.json() : { available: false }))
      .then(d => Boolean(d?.available))
      .catch(() => false);
  }
  return statusCache;
}

export function resetAiStatusCacheForTests() {
  statusCache = null;
}

export function describeAssessment(a: Assessment): string {
  const match = a.matches_report === true ? 'The photo seems to show the reported problem'
    : a.matches_report === false ? 'The photo does not clearly show the reported problem'
    : 'It is unclear whether the photo shows the reported problem';
  const light = { dark: 'the scene looks dark', dim: 'the scene looks dimly lit', lit: 'the scene looks lit', unclear: 'lighting is unclear' }[a.lighting];
  const conf = a.confidence >= 0.75 ? 'fairly confident' : a.confidence >= 0.4 ? 'somewhat confident' : 'not confident';
  return `${match}; ${light} (AI is ${conf}).${a.visible_issue ? ` ${a.visible_issue}` : ''}`;
}

export const AiPhotoCheck: React.FC<Props> = ({ photo, category, description }) => {
  const [available, setAvailable] = useState(false);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetchAvailable().then(v => { if (alive) setAvailable(v); });
    return () => { alive = false; };
  }, []);

  // New photo -> ask again
  useEffect(() => {
    setConsent(false);
    setResult(null);
    setError(null);
  }, [photo]);

  if (!available) return null;

  const run = async () => {
    const url = apiUrl('/api/reports/assess');
    if (!url) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category, description: description.slice(0, 600), photo, consent: true })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data?.detail === 'string' ? data.detail : 'The AI check is not available right now.');
        return;
      }
      setResult(describeAssessment(data.assessment as Assessment));
    } catch {
      setError('Could not reach the Lantern server for the AI check.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-testid="ai-photo-check" style={{ marginTop: '6px', padding: '8px', borderRadius: '6px', border: '1px solid var(--border-subtle)', fontSize: '11px', color: 'var(--text-secondary)' }}>
      <label style={{ display: 'flex', gap: '6px', alignItems: 'flex-start', cursor: 'pointer' }}>
        <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} style={{ marginTop: '2px' }} />
        <span>
          Ask AI to check this photo (optional). The photo, category and description are sent to Google Gemini through
          Lantern&apos;s server for this check only and are not stored. Avoid photos where people can be identified.
        </span>
      </label>
      {consent && !result && (
        <button type="button" onClick={run} disabled={busy} className="btn-civic" style={{ marginTop: '6px', padding: '5px 10px', fontSize: '11px' }}>
          {busy ? <><Loader2 size={12} className="spin" /> Checking…</> : <><Sparkles size={12} /> Check photo</>}
        </button>
      )}
      {result && (
        <div data-testid="ai-photo-result" style={{ marginTop: '6px', color: '#bfdbfe' }}>
          {result} <span style={{ color: 'var(--text-muted)' }}>AI suggestion only; it does not verify the report or change routes.</span>
        </div>
      )}
      {error && <div role="alert" style={{ marginTop: '6px', color: '#fecaca' }}>{error}</div>}
    </div>
  );
};

export default AiPhotoCheck;
