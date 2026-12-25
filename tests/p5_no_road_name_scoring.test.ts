import { describe, it, expect } from 'vitest';
import { evaluateCorridorFactors } from '../src/engine/routing/routeHelpers';
import { RouteManeuver } from '../src/types/routing';

describe('P5: Road names never affect lighting or composite safety score', () => {
  const coords: [number, number][] = [
    [18.5204, 73.8567],
    [18.5240, 73.8600],
    [18.5280, 73.8640],
  ];

  const makeManeuvers = (roadName: string): RouteManeuver[] => [
    {
      id: 'm1',
      type: 'depart',
      instruction: `Head out on ${roadName}`,
      roadName,
      coordinates: coords[0],
      distanceMeters: 500,
      durationSeconds: 60,
      safetyScore: 0,
      lightingLux: 0,
      isRecommended: true,
    },
    {
      id: 'm2',
      type: 'turn',
      instruction: `Continue onto ${roadName}`,
      roadName,
      coordinates: coords[1],
      distanceMeters: 500,
      durationSeconds: 60,
      safetyScore: 0,
      lightingLux: 0,
      isRecommended: true,
    },
  ];

  it('produces the exact same lighting and compositeScore regardless of road names', () => {
    const fUnnamed = evaluateCorridorFactors(coords, [], makeManeuvers('Unnamed Alley'));
    const fHighway = evaluateCorridorFactors(coords, [], makeManeuvers('Main Highway Ring Road Boulevard NH-48'));
    const fEmpty = evaluateCorridorFactors(coords, [], []);

    expect(fHighway.lighting).toBe(fUnnamed.lighting);
    expect(fHighway.compositeScore).toBe(fUnnamed.compositeScore);
    expect(fEmpty.lighting).toBe(fUnnamed.lighting);
    expect(fEmpty.compositeScore).toBe(fUnnamed.compositeScore);
  });
});
