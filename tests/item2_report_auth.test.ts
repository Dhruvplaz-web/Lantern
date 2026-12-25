import { describe, it, expect, vi, afterEach } from 'vitest';
import { CitizenReport } from '../src/types/routing';

const REPORT: CitizenReport = {
  id: 'rep_auth_1',
  category: 'broken_lamp',
  title: 'Streetlamp dark near subway',
  description: 'Three lamps dead for 200 m',
  coordinates: [18.5204, 73.8567],
  reportedAt: Date.now(),
  status: 'pending',
  upvotes: 1,
  urgency: 'high',
  landmarkName: 'Near 18.52, 73.86',
};

describe('Item 2: frontend report submission auth mapping', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
    vi.doUnmock('../src/config/firebase');
  });

  it.each([401, 403, 503])('maps HTTP %s to auth_required without claiming success', async (status) => {
    const { submitCitizenReport } = await import('../src/services/reportService');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ detail: 'Sign in required' }), { status, headers: { 'Content-Type': 'application/json' } }))
    );
    const out = await submitCitizenReport(REPORT);
    expect(out.ok).toBe(false);
    if (!out.ok) {
      expect(out.reason).toBe('auth_required');
      expect(out.message).toMatch(/sign in|account/i);
    }
  });

  it('sends Authorization: Bearer <idToken> when Firebase user is signed in', async () => {
    vi.doMock('../src/config/firebase', () => ({
      isFirebaseConfigured: true,
      auth: {
        currentUser: {
          uid: 'uid_alice',
          isAnonymous: false,
          getIdToken: vi.fn(async () => 'firebase_id_tok_123'),
        },
      },
      googleProvider: {},
    }));
    const { submitCitizenReport } = await import('../src/services/reportService');
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          success: true,
          message: 'Report stored.',
          report: {
            ...REPORT,
            reportedAt: Date.now(),
            quorum_count: 1,
            quorum_required: 3,
            affects_routing: false,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const out = await submitCitizenReport(REPORT);
    expect(out.ok).toBe(true);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer firebase_id_tok_123');
    if (out.ok) {
      expect(out.affectsRouting).toBe(false);
    }
  });
});
