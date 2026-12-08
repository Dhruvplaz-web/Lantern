/**
 * Street segment details for the "street view" panel.
 *
 * Earlier versions attached stock photos and invented camera counts, open-shop counts and
 * field-audit notes (attributed to a real audit organisation) to any road. None of that came from a real survey, so it has been
 * removed. Only the lighting ESTIMATE the router already uses is shown, plus a link to real
 * street imagery the user can open themselves.
 */

import { StreetViewData } from '../components/Map/StreetViewModal';

export function getStreetViewDataForSegment(
  _edgeId: string,
  segmentName?: string,
  coords?: [number, number][],
  lightingFactor?: number
): StreetViewData | null {
  if (!coords || coords.length === 0) return null;
  const mid = coords[Math.floor(coords.length / 2)];
  return {
    title: segmentName || 'Road segment',
    locationName: `${mid[0].toFixed(4)}°N, ${mid[1].toFixed(4)}°E`,
    coordinates: mid,
    lightingEstimate: lightingFactor !== undefined && Number.isFinite(lightingFactor)
      ? Math.round(Math.max(0, Math.min(1, lightingFactor)) * 100)
      : null
  };
}
