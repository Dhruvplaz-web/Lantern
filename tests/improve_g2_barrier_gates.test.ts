import { describe, it, expect } from 'vitest';
import { auditPedestrianRoute, type OsmSafetyContext } from '../src/engine/routing/safetyScoring';

const START: [number, number] = [18.52, 73.85];
const END: [number, number] = [18.52, 73.854];

describe('G2: OSM barrier=gate and access=private pedestrian audit', () => {
  it('blocks routes with a locked/prohibited gate (foot=no or foot=private)', () => {
    const ctx: OsmSafetyContext = {
      available: true,
      source: 'OpenStreetMap',
      ways: [
        { lit: 'unknown', highway: 'residential', foot: 'yes', coords: [START, END] },
      ],
      places: [],
      barriers: [
        { kind: 'gate', lat: 18.52, lon: 73.852, foot: 'no' },
      ],
    };

    const audit = auditPedestrianRoute([START, END], ctx);
    expect(audit.status).toBe('prohibited');
    expect(audit.prohibitedSamples).toBeGreaterThan(0);
    expect(audit.prohibitedReasons.some(r => r.includes('barrier=gate'))).toBe(true);
  });

  it('allows pedestrian-permitted wicket_gate or gate with foot=yes without blocking or warning', () => {
    const ctx: OsmSafetyContext = {
      available: true,
      source: 'OpenStreetMap',
      ways: [
        { lit: 'unknown', highway: 'residential', foot: 'yes', coords: [START, END] },
      ],
      places: [],
      barriers: [
        { kind: 'wicket_gate', lat: 18.52, lon: 73.851, foot: 'yes' },
        { kind: 'gate', lat: 18.52, lon: 73.853, foot: 'permissive' },
      ],
    };

    const audit = auditPedestrianRoute([START, END], ctx);
    expect(audit.status).not.toBe('prohibited');
    expect(audit.warnings.some(w => /gate|barrier/i.test(w))).toBe(false);
  });

  it('warns clearly on unannotated barrier=gate or access=private gate on through-routes', () => {
    const ctx: OsmSafetyContext = {
      available: true,
      source: 'OpenStreetMap',
      ways: [
        { lit: 'unknown', highway: 'residential', foot: 'yes', coords: [START, END] },
      ],
      places: [],
      barriers: [
        { kind: 'gate', lat: 18.52, lon: 73.852, access: 'private' },
      ],
    };

    const audit = auditPedestrianRoute([START, END], ctx);
    expect(audit.status).not.toBe('prohibited');
    expect(audit.warnings.some(w => /gate/i.test(w))).toBe(true);
  });
});
