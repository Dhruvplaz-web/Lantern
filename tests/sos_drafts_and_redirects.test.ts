import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { buildWhatsAppHref } from '../src/services/directActionService';
import { sosMessage, policeMessage, buildSmsHref } from '../src/utils/sms';
import { recordSosEvent, readSosLog } from '../src/services/sosLogService';

describe('Unified SOS drafts, redirects & offline emergency log', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    (globalThis as any).localStorage = {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => store.set(k, String(v)),
      removeItem: (k: string) => store.delete(k),
      clear: () => store.clear(),
    };
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('normalizes Indian numbers cleanly in buildWhatsAppHref', () => {
    expect(buildWhatsAppHref('98765 43210', 'Help now')).toBe('https://wa.me/919876543210?text=Help%20now');
    expect(buildWhatsAppHref('09876543210', 'Help')).toBe('https://wa.me/919876543210?text=Help');
    expect(buildWhatsAppHref('+91-98765-43210', 'SOS')).toBe('https://wa.me/919876543210?text=SOS');
    expect(buildWhatsAppHref(undefined, 'Pick contact')).toBe('https://wa.me/?text=Pick%20contact');
  });

  it('includes offline DIGIPIN, route, note & live link in sosMessage and policeMessage', () => {
    const sos = sosMessage({
      name: 'Dhruv',
      position: [18.5018, 73.8636],
      accuracyM: 22,
      routeName: 'Swargate to Kharadi',
      note: 'Red auto near flyover',
      trackingUrl: 'https://surakshit-path.onrender.com/?mode=track#abc.xyz',
      battery: 42,
    });
    expect(sos).toMatch(/DIGIPIN:\s*[A-Z0-9]{3}-[A-Z0-9]{3}-[A-Z0-9]{4}/);
    expect(sos).toContain('Swargate to Kharadi');
    expect(sos).toContain('Red auto near flyover');
    expect(sos).toContain('https://maps.google.com/?q=18.50180,73.86360');
    expect(sos).toContain('112');

    const pol = policeMessage({
      stationName: 'Swargate Police Station',
      position: [18.5018, 73.8636],
      note: 'Stuck near bus depot',
    });
    expect(pol).toContain('Swargate Police Station');
    expect(pol).toMatch(/DIGIPIN:\s*[A-Z0-9]{3}-[A-Z0-9]{3}-[A-Z0-9]{4}/);
    expect(pol).toContain('Stuck near bus depot');
    expect(buildSmsHref(['112'], pol, 'Android')).toMatch(/^sms:112\?body=/);
  });

  it('saves SOS event offline even when fetch fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    const entry = await recordSosEvent({
      channel: 'manual_post',
      coords: [18.5018, 73.8636],
      stationName: 'Swargate Police Station',
      note: 'Offline test note',
    });
    expect(entry.synced).toBe(false);
    expect(entry.digipin).toMatch(/^[A-Z0-9]{3}-[A-Z0-9]{3}-[A-Z0-9]{4}$/);
    expect(readSosLog()).toHaveLength(1);
    expect(readSosLog()[0].note).toBe('Offline test note');
  });
});
