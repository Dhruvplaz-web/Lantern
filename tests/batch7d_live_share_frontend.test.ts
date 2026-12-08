import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildTrackingUrl, parseTrackingHash, locationShareService } from '../src/services/locationShareService';
import { realtimeTelemetry } from '../src/services/realtimeTelemetryBridge';
import { ZeroInstallGuardianView, describeAge } from '../src/components/Guardian/ZeroInstallGuardianView';

const mem = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
  setItem: (k: string, v: string) => mem.set(k, String(v)),
  removeItem: (k: string) => mem.delete(k),
  clear: () => mem.clear()
};

const pos = (lat: number, lon: number, acc = 10) => ({ coords: { latitude: lat, longitude: lon, accuracy: acc }, timestamp: Date.now() });

describe('Batch 7D: tracking links', () => {
  it('round-trips share id and view key through the URL fragment', () => {
    const url = buildTrackingUrl('AbCdEfGh123_', 'Key-1234567890abcdef', 'https://lantern.example');
    expect(url).toBe('https://lantern.example/?mode=track#AbCdEfGh123_.Key-1234567890abcdef');
    expect(parseTrackingHash(new URL(url).hash)).toEqual({ shareId: 'AbCdEfGh123_', viewKey: 'Key-1234567890abcdef' });
  });

  it('rejects incomplete or malformed fragments', () => {
    for (const h of ['', '#', '#abc', '#abcdefgh.', '#.abcdefghij', '#ab<cdefgh.ijklmnopq', '#short.key']) {
      expect(parseTrackingHash(h)).toBeNull();
    }
  });

  it('describes position age in plain words', () => {
    expect(describeAge(5)).toBe('just now');
    expect(describeAge(40)).toBe('40 seconds ago');
    expect(describeAge(600)).toBe('10 min ago');
    expect(describeAge(3900)).toBe('1 h 5 min ago');
  });

  it('guardian page with a bad link explains the problem instead of showing a position', () => {
    const html = renderToStaticMarkup(React.createElement(ZeroInstallGuardianView, { hash: '#broken' }));
    expect(html).toContain('guardian-error');
    expect(html).toContain('link is incomplete');
  });
});

describe('Batch 7D: commuter live sharing service', () => {
  let watchCb: ((p: any) => void) | null = null;
  const calls: { url: string; init: RequestInit }[] = [];

  beforeEach(() => {
    mem.clear();
    calls.length = 0;
    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition: (ok: (p: any) => void) => ok(pos(28.6315, 77.2167)),
        watchPosition: (cb: (p: any) => void) => { watchCb = cb; return 7; },
        clearWatch: vi.fn()
      },
      clipboard: { writeText: vi.fn(async () => {}) }
    });
    vi.stubGlobal('window', { location: { origin: 'https://lantern.example' } });
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ url: String(url), init });
      if (String(url).endsWith('/api/live-share/start')) {
        return new Response(JSON.stringify({ share_id: 'shareABCDEFGH', owner_token: 'owner-secret-token', view_key: 'viewKEY12345678', expires_at: Date.now() / 1000 + 3600 }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }));
  });

  afterEach(() => {
    locationShareService.stopSharing();
    vi.unstubAllGlobals();
  });

  it('starts a share, sends the first fix with the owner token, and builds the guardian link', async () => {
    const s = await locationShareService.startSharing('Mom', '+91 90000 00000', { durationMinutes: 60, displayName: 'Priya' });
    expect(s.isActive).toBe(true);
    expect(s.shareUrl).toBe('https://lantern.example/?mode=track#shareABCDEFGH.viewKEY12345678');
    const start = calls.find(c => c.url.endsWith('/start'))!;
    expect(JSON.parse(String(start.init.body))).toEqual({ display_name: 'Priya', expires_in_minutes: 60 });
    const upd = calls.find(c => c.url.includes('/update'))!;
    expect((upd.init.headers as any).Authorization).toBe('Bearer owner-secret-token');
    expect(JSON.parse(String(upd.init.body))).toMatchObject({ lat: 28.6315, lon: 77.2167 });
    expect(locationShareService.getSession().lastSentAt).toBeGreaterThan(0);
  });

  it('throttles: a tiny move right away is not sent, a 30 m move is', async () => {
    await locationShareService.startSharing();
    const sentBefore = calls.filter(c => c.url.includes('/update')).length;
    watchCb!(pos(28.63151, 77.21671));
    await new Promise(r => setTimeout(r, 0));
    expect(calls.filter(c => c.url.includes('/update')).length).toBe(sentBefore);
    watchCb!(pos(28.6318, 77.2167)); // ~33 m north
    await new Promise(r => setTimeout(r, 0));
    expect(calls.filter(c => c.url.includes('/update')).length).toBe(sentBefore + 1);
  });

  it('SOS is delivered through the active share; without a share it reports not delivered', async () => {
    const none = await realtimeTelemetry.publishTelemetry({ type: 'EMERGENCY_SOS' } as any);
    expect(none.delivered).toBe(false);
    await locationShareService.startSharing();
    const res = await realtimeTelemetry.publishTelemetry({ type: 'EMERGENCY_SOS' } as any);
    expect(res.delivered).toBe(true);
    const last = calls.filter(c => c.url.includes('/update')).pop()!;
    expect(JSON.parse(String(last.init.body)).sos).toBe(true);
  });

  it('stop tells the server and forgets the owner token', async () => {
    await locationShareService.startSharing();
    expect(mem.size).toBe(1);
    locationShareService.stopSharing();
    expect(calls.some(c => c.url.endsWith('/stop'))).toBe(true);
    expect(mem.size).toBe(0);
    expect(locationShareService.getSession().isActive).toBe(false);
  });

  it('refuses honestly when location permission is denied', async () => {
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition: (_ok: any, err: any) => err({ code: 1 }), watchPosition: vi.fn(), clearWatch: vi.fn() } });
    await expect(locationShareService.startSharing()).rejects.toThrow(/permission was denied/);
    expect(calls.length).toBe(0);
  });
});

describe('Safe-arrival timer and low battery (phone side)', () => {
  const calls: { url: string; init: RequestInit }[] = [];
  let battery = { level: 0.8, charging: false };
  beforeEach(() => {
    mem.clear();
    calls.length = 0;
    battery = { level: 0.8, charging: false };
    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition: (ok: (p: any) => void) => ok(pos(18.52, 73.85)),
        watchPosition: () => 3,
        clearWatch: vi.fn()
      },
      getBattery: async () => battery,
      vibrate: vi.fn()
    });
    vi.stubGlobal('window', { location: { origin: 'https://lantern.example' } });
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ url: String(url), init });
      const now = Date.now() / 1000;
      if (String(url).endsWith('/start')) {
        return new Response(JSON.stringify({ share_id: 'shareABCDEFGH', owner_token: 'tok', view_key: 'viewKEY12345678', expires_at: now + 7200, expected_by: now + 1200 }), { status: 200 });
      }
      if (String(url).endsWith('/extend')) return new Response(JSON.stringify({ ok: true, expected_by: now + 2100, expires_at: now + 7200 }), { status: 200 });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }));
  });
  afterEach(() => {
    locationShareService.stopSharing();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('sends the reach-by time and asks "are you safe?" when it passes', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const s = await locationShareService.startSharing('Mom', '', { expectedInMinutes: 20 });
    expect(JSON.parse(String(calls.find(c => c.url.endsWith('/start'))!.init.body)).expected_in_minutes).toBe(20);
    expect(s.expectedBy).toBeGreaterThan(Date.now());
    expect(locationShareService.getSession().checkInDue).toBe(false);
    vi.advanceTimersByTime(20 * 60 * 1000 + 1000);
    expect(locationShareService.getSession().checkInDue).toBe(true);
  });

  it('+15 min moves the time and clears the prompt; "arrived" ends sharing', async () => {
    await locationShareService.startSharing('Mom', '', { expectedInMinutes: 20 });
    expect(await locationShareService.extendCheckIn(15)).toBe(true);
    const sess = locationShareService.getSession();
    expect(sess.checkInDue).toBe(false);
    expect(JSON.parse(String(calls.find(c => c.url.endsWith('/extend'))!.init.body))).toEqual({ extra_minutes: 15 });
    expect(await locationShareService.confirmArrived()).toBe(true);
    expect(calls.some(c => c.url.endsWith('/arrived'))).toBe(true);
    expect(locationShareService.getSession().isActive).toBe(false);
    expect(locationShareService.getSession().arrivedAt).toBeGreaterThan(0);
    expect(mem.size).toBe(0);
  });

  it('if "arrived" cannot reach the server, sharing continues and says so', async () => {
    await locationShareService.startSharing('Mom', '', { expectedInMinutes: 20 });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    expect(await locationShareService.confirmArrived()).toBe(false);
    expect(locationShareService.getSession().isActive).toBe(true);
    expect(locationShareService.getSession().error).toMatch(/not been told you arrived/);
  });

  it('marks low battery (not while charging)', async () => {
    battery = { level: 0.12, charging: false };
    await locationShareService.startSharing();
    expect(locationShareService.getSession().lowBattery).toBe(true);
    expect(locationShareService.getSession().batteryLevel).toBe(12);
    locationShareService.stopSharing();
    battery = { level: 0.12, charging: true };
    await locationShareService.startSharing();
    expect(locationShareService.getSession().lowBattery).toBe(false);
  });
});
