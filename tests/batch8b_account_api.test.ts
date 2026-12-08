import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('../src/config/firebase', () => ({
  isFirebaseConfigured: true,
  auth: { currentUser: { getIdToken: async () => 'id-token-123' } }
}));

import { accountApi, AccountApiError, inviteLink, STATUS_LABELS } from '../src/services/accountApi';

describe('Batch 8B: account API client', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends the Firebase ID token as a Bearer header', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ uid: 'u1', memberships: [] }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    await accountApi.me();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/api/me');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer id-token-123');
  });

  it('turns server errors into readable messages with the status code', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ detail: 'Your role in this organisation does not allow this.' }), { status: 403 })));
    await expect(accountApi.members('org_x')).rejects.toMatchObject({ status: 403, message: 'Your role in this organisation does not allow this.' });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    const err = await accountApi.me().catch(e => e);
    expect(err).toBeInstanceOf(AccountApiError);
    expect(err.status).toBe(0);
  });

  it('posts status changes as JSON and encodes ids', async () => {
    const fetchMock = vi.fn(async () => new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    await accountApi.civicSetStatus('org/1', 'rep 2', { status: 'fixed', note: 'Repaired' });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/api/civic/org%2F1/reports/rep%202/status');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ status: 'fixed', note: 'Repaired' });
  });

  it('builds invite links and has a label for every status', () => {
    expect(inviteLink('tok_ABC', 'https://lantern.example')).toBe('https://lantern.example/?invite=tok_ABC');
    for (const s of ['pending', 'acknowledged', 'in_progress', 'fixed', 'not_reproducible', 'duplicate'] as const) {
      expect(STATUS_LABELS[s]).toBeTruthy();
    }
  });

  it('no demo identity impersonates a real organisation or person', async () => {
    const fs = await import('fs');
    const src = fs.readFileSync('src/services/firebaseAuthService.ts', 'utf-8');
    const demoBlock = src.slice(src.indexOf('export const DEMO_CIVIC_ADMIN_USER'), src.indexOf('export async function signInAsRole'));
    expect(demoBlock.length).toBeGreaterThan(100);
    expect(demoBlock).not.toMatch(/punecorporation|punepolice|techmahindra|@gmail\.com|\+91/);
    expect(src).not.toContain('+91 98000 00000');
  });
});
