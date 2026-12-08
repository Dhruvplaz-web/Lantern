import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  submitCitizenReport,
  fetchNearbyReports,
  escapeHtml,
  decodeServerText,
  isSafePhotoDataUrl
} from '../src/services/reportService';
import { createDynamicEventFromReport } from '../src/services/hazardService';
import { CitizenReport } from '../src/types/routing';

const REPORT: CitizenReport = {
  id: 'local_1',
  category: 'broken_lamp',
  title: 'Streetlight out',
  description: 'Three poles dark near the gate',
  coordinates: [28.6315, 77.2167],
  reportedAt: Date.now(),
  status: 'pending',
  upvotes: 1,
  urgency: 'high',
  landmarkName: 'Near gate'
};

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('Batch 5E: report submission is real and honest', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('POSTs to /api/reports and reports the server quorum, not a fake "verified"', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(200, {
      success: true,
      message: 'Report stored.',
      report: {
        id: 'rep_1', title: 'Streetlight out', category: 'broken_lamp', urgency: 'high',
        description: 'Three poles dark', coordinates: [28.6315, 77.2167], reportedAt: Date.now(),
        quorum_count: 1, quorum_required: 3, affects_routing: false
      }
    }));
    vi.stubGlobal('fetch', fetchMock);
    const out = await submitCitizenReport(REPORT);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/api/reports');
    expect(init.method).toBe('POST');
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.affectsRouting).toBe(false);
      expect(out.quorumCount).toBe(1);
      expect(out.report.status).toBe('pending');
    }
  });

  it.each([
    [429, 'rate_limited'],
    [409, 'duplicate'],
    [422, 'invalid'],
    [500, 'server_error']
  ])('maps HTTP %s to a failed outcome (%s) and never claims success', async (status, reason) => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(status, { detail: 'x' })));
    const out = await submitCitizenReport(REPORT);
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.reason).toBe(reason);
  });

  it('network failure is reported as offline with "nothing was saved"', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    const out = await submitCitizenReport(REPORT);
    expect(out.ok).toBe(false);
    if (!out.ok) {
      expect(out.reason).toBe('offline');
      expect(out.message).toMatch(/nothing was saved/i);
    }
  });

  it('never forwards a non-image photo URL', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(500, {}));
    vi.stubGlobal('fetch', fetchMock);
    await submitCitizenReport({ ...REPORT, photoUrl: 'javascript:alert(1)' });
    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body.photoUrl).toBeNull();
  });

  it('fetchNearbyReports decodes server-escaped text, drops unsafe photos and keeps quorum flags', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(200, {
      reports: [
        { id: 'rep_a', title: 'Tom &amp; Jerry &lt;b&gt;', description: 'ok desc', category: 'broken_lamp', urgency: 'high',
          coordinates: [28.63, 77.21], reportedAt: 1, photoUrl: 'https://evil.example/x.png', affects_routing: true, quorum_count: 3, quorum_required: 3 },
        { id: 'bad', coordinates: [null, 'x'] }
      ]
    })));
    const reports = await fetchNearbyReports([28.63, 77.21]);
    expect(reports).toHaveLength(1);
    expect(reports![0].title).toBe('Tom & Jerry <b>');
    expect(reports![0].photoUrl).toBeUndefined();
    expect(reports![0].affectsRouting).toBe(true);
  });
});

describe('Batch 5E: rendering helpers and hazard snapping', () => {
  it('escapeHtml neutralises markup; decode+escape round-trips safely', () => {
    expect(escapeHtml('<img src=x onerror=alert(1)>')).toBe('&lt;img src=x onerror=alert(1)&gt;');
    expect(escapeHtml(decodeServerText('&lt;script&gt;'))).toBe('&lt;script&gt;');
    expect(isSafePhotoDataUrl('data:image/png;base64,AAAA')).toBe(true);
    expect(isSafePhotoDataUrl('data:image/svg+xml;base64,AAAA')).toBe(false);
    expect(isSafePhotoDataUrl('data:image/png;base64,AA"><script>')).toBe(false);
  });

  it('a Delhi report is not snapped to a Pune road 1,000+ km away', () => {
    const ev = createDynamicEventFromReport({ ...REPORT, id: 'rep_delhi' });
    expect(ev.affectedEdgeIds).toEqual([]);
    expect(ev.description).toBe(REPORT.description);
    expect(ev.coordinates).toEqual(REPORT.coordinates);
  });
});
