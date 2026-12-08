import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { realtimeTelemetry } from '../src/services/realtimeTelemetryBridge';

describe('Batch 1B: Temporary shutdown of ntfy.sh and /track/ links', () => {
  it('F-S19: publishTelemetry reports not delivered and makes no ntfy.sh calls', async () => {
    const res = await realtimeTelemetry.publishTelemetry({
      tripId: 'test_trip',
      type: 'TELEMETRY_UPDATE',
      commuterName: 'Test',
      coordinates: [18.52, 73.85],
      speedKmh: 5,
      batteryPercent: 90,
      crossTrackMeters: 0,
      isDeviated: false,
      isStationary: false,
      activeRouteName: 'Test Route',
      progressPercent: 10,
      timestamp: Date.now()
    });
    // Routine telemetry is never broadcast publicly (live sharing sends positions itself, Batch 7D).
    expect(res.delivered).toBe(false);

    const bridgeSrc = fs.readFileSync(path.resolve('src/services/realtimeTelemetryBridge.ts'), 'utf8');
    expect(bridgeSrc).not.toContain('https://ntfy.sh');
  });

  it('F-S12: locationShareService does not generate /track/ links', () => {
    const shareSrc = fs.readFileSync(path.resolve('src/services/locationShareService.ts'), 'utf8');
    expect(shareSrc).not.toContain('/track/');
  });
});
