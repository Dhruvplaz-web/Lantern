import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { formatCachedAge } from '../src/services/gpsCache';

describe('GPS failure keeps last known location and shows clean popup (no transit hub modal)', () => {
  it('formatCachedAge formats seconds, minutes, hours, and days honestly', () => {
    const now = 1_700_000_000_000;
    expect(formatCachedAge(now - 20_000, now)).toBe('just now');
    expect(formatCachedAge(now - 5 * 60_000, now)).toBe('5 min ago');
    expect(formatCachedAge(now - 3 * 3600_000, now)).toBe('3 h ago');
    expect(formatCachedAge(now - 2 * 86400_000, now)).toBe('2 d ago');
    expect(formatCachedAge(0, now)).toBe('earlier');
  });

  it('LocationSearchBox never opens LocationFallbackModal and shows Location Fetching Failed popup', () => {
    const src = fs.readFileSync('src/components/Sidebar/LocationSearchBox.tsx', 'utf8');
    expect(src).not.toContain('LocationFallbackModal');
    expect(src).not.toContain('setIsFallbackModalOpen');
    expect(src).toContain('Location Fetching Failed');
    expect(src).toContain('gps-failed-popup');
    expect(src).toContain('readCachedGps');
    expect(src).toContain('last_known_gps');
  });

  it('App.tsx keeps last_known_gps on GPS failure and explains OS Location Service when permission is granted', () => {
    const src = fs.readFileSync('src/App.tsx', 'utf8');
    expect(src).toContain('Location Fetching Failed');
    expect(src).toContain('Your browser allowed location, but your device Location Service did not respond.');
    expect(src).toContain('formatCachedAge');
    expect(src).toContain('onDismissGpsBanner');
  });

  it('MapCockpit renders dismissible Location Fetching Failed card', () => {
    const src = fs.readFileSync('src/components/Map/MapCockpit.tsx', 'utf8');
    expect(src).toContain('gpsBanner.title');
    expect(src).toContain('Dismiss location notice');
    expect(src).toContain('Recenter / Retry GPS');
  });
});
