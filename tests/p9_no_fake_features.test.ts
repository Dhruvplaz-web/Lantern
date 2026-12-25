import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');

describe('P9: Disconnect fake ML/TreeSHAP, test-ping timer, seeded events, and gate demo screens', () => {
  it('disconnects TreeShapWaterfall and hardcoded initial dynamicEvents from App.tsx', () => {
    const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf-8');
    expect(appSrc).not.toMatch(/TreeShapWaterfall/);
    expect(appSrc).not.toMatch(/ML Radar/);
    expect(appSrc).not.toMatch(/event_baner_blackout|event_sus_crowd/);
    expect(appSrc).toMatch(/useState<DynamicEvent\[\]>\(\[\]\)/);
  });

  it('gates CabRideShieldModal and Ride Shield triggers behind FEATURES.demoDashboards', () => {
    const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf-8');
    expect(appSrc).toMatch(/FEATURES\.demoDashboards\s*\?\s*\(\)\s*=>\s*setIsCabShieldOpen\(true\)\s*:\s*undefined/);
    expect(appSrc).toMatch(/FEATURES\.demoDashboards\s*&&[\s\S]{0,120}<CabRideShieldModal/);
  });

  it('removes fake simulated test-ping timer from TrustedGuardianModal.tsx', () => {
    const modalSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/Guardian/TrustedGuardianModal.tsx'),
      'utf-8'
    );
    expect(modalSrc).not.toMatch(/handleSendTestPing/);
    expect(modalSrc).not.toMatch(/Simulate SMS Alert Ping/i);
    expect(modalSrc).not.toMatch(/Test Ping Dispatched/i);
  });
});
