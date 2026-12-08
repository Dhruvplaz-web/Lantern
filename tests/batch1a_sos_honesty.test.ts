import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { dispatchEmergencyAlert } from '../src/engine/telemetryWatchdog';
import type { AnomalyCheckState, TelemetryState, RouteOption } from '../src/types/routing';

describe('Batch 1A: SOS & Check-In Honesty', () => {
  it('F-E18: dispatchEmergencyAlert returns success:false and reports automatic alerts not available', async () => {
    const anomaly: AnomalyCheckState = {
      isOpen: true,
      reason: 'deviation',
      countdownSeconds: 15,
      sosDispatched: false
    };
    const telemetry: TelemetryState = {
      currentPosition: [18.55, 73.79],
      activeSegmentIndex: 0,
      progressPercent: 10,
      speedKmh: 0,
      crossTrackDistanceMeters: 120,
      isDeviated: true,
      isStationary: false,
      dwellTimeSeconds: 0
    };
    const route: RouteOption = {
      id: 'route_safe',
      name: 'Safe Corridor',
      tagline: 'Test',
      routeType: 'safe',
      distanceMeters: 1000,
      durationMinutes: 12,
      safetyScore: 85,
      betaUsed: 0.85,
      factors: { lighting: 0.8, activity: 0.8, transit: 0.8, emergency: 0.8, incidentPenalty: 0, compositeScore: 85 },
      coordinates: [[18.55, 73.79], [18.56, 73.80]],
      segments: [],
      reasons: []
    };

    const res = await dispatchEmergencyAlert(anomaly, telemetry, route, 'Test User');
    expect(res.success).toBe(false);
    expect(res.dispatchId).toBe('');
    expect(res.message.toLowerCase()).toContain('automatic alerts not available');
  });

  it('F-APP05: opening a safety check-in in App.tsx does not publish EMERGENCY_SOS', () => {
    const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    const match = appSrc.match(/const triggerAnomalyCheck = useCallback\([\s\S]*?\}, \[[^\]]*\]\);/);
    expect(match).not.toBeNull();
    expect(match![0]).not.toContain('publishTelemetry');
    expect(match![0]).not.toContain('EMERGENCY_SOS');
  });

  it('F-C10: EmergencySosModal never reveals duress PIN 9999 or deceptive dismissal text', () => {
    const sosSrc = fs.readFileSync(path.resolve('src/components/Emergency/EmergencySosModal.tsx'), 'utf8');
    expect(sosSrc).not.toContain('PIN: 9999');
    expect(sosSrc).not.toContain('Enter Duress PIN (9999)');
    expect(sosSrc).not.toContain('Deceptive dismissal active');
  });
});
