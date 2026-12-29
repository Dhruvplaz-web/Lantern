import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  isBatteryLow,
  findNearestHelpPoint,
  formatShortDistance,
} from '../src/hooks/useBatteryLevel';
import type { SafeHaven } from '../src/types/routing';

describe('Phase 3: Battery-Aware Night-Walk HUD helpers & honesty rules', () => {
  it('classifies battery level safely and never flags unknown/null battery as low', () => {
    expect(isBatteryLow(0.18)).toBe(true);
    expect(isBatteryLow(0.2)).toBe(true);
    expect(isBatteryLow(0.21)).toBe(false);
    expect(isBatteryLow(0.95)).toBe(false);
    expect(isBatteryLow(null)).toBe(false);
    expect(isBatteryLow(Number.NaN)).toBe(false);
    expect(isBatteryLow(-0.1)).toBe(false);
  });

  it('returns null when havens list is empty or origin invalid (HUD falls back to Call 112)', () => {
    expect(findNearestHelpPoint([18.52, 73.85], [])).toBeNull();
    expect(findNearestHelpPoint(undefined, [])).toBeNull();
    expect(findNearestHelpPoint([Number.NaN, 73.85], [])).toBeNull();
  });

  it('finds the closest mapped help point with real haversine distance', () => {
    const havens: SafeHaven[] = [
      {
        id: 'closer_clinic',
        name: 'Smile Dental Clinic',
        type: 'hospital',
        coordinates: [18.5205, 73.8505],
        address: '',
        timing: '',
      },
      {
        id: 'closer_hostel',
        name: 'City Boys Hostel',
        type: 'women_shelter',
        coordinates: [18.5202, 73.8502],
        address: '',
        timing: '',
      },
      {
        id: 'far',
        name: 'Far Hospital',
        type: 'hospital',
        coordinates: [18.56, 73.85],
        address: '',
        timing: '',
      },
      {
        id: 'near',
        name: 'Shivajinagar Police Station',
        type: 'police',
        coordinates: [18.522, 73.851],
        address: '',
        timing: '',
      },
      {
        id: 'nullcoord',
        name: 'No Pin',
        type: 'women_shelter',
        coordinates: null,
        address: '',
        timing: '',
      },
    ];
    const nearest = findNearestHelpPoint([18.52, 73.85], havens);
    expect(nearest).not.toBeNull();
    expect(nearest!.id).toBe('near');
    expect(nearest!.name).toBe('Shivajinagar Police Station');
    expect(nearest!.distanceMeters).toBeGreaterThan(200);
    expect(nearest!.distanceMeters).toBeLessThan(300);
    expect(formatShortDistance(nearest!.distanceMeters)).toMatch(/^\d+ m$/);
    expect(formatShortDistance(1500)).toBe('1.5 km');
    expect(formatShortDistance(1440)).toBe('1.4 km');
  });

  it('guards Night HUD behind FEATURES.nightHud, removes misleading lit claim, and uses >=48px thumb targets', () => {
    const hudSrc = readFileSync(
      resolve('src/components/Navigation/NavigationCockpitHud.tsx'),
      'utf8'
    );
    expect(hudSrc).toContain('FEATURES.nightHud');
    expect(hudSrc).toContain('Emergency: Call 112');
    expect(hudSrc).toContain('href="tel:112"');
    expect(hudSrc).toContain("minHeight: '56px'");
    expect(hudSrc).not.toContain('Verified Lit Corridor • High Natural Surveillance');

    const hookSrc = readFileSync(resolve('src/hooks/useBatteryLevel.ts'), 'utf8');
    expect(hookSrc).toContain('typeof nav.getBattery');
    expect(hookSrc).toContain('removeEventListener');
  });
});
