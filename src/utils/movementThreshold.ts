import { useEffect, useRef, useState } from 'react';

export const DEFAULT_MOVEMENT_THRESHOLD_METERS = 500;
const FALLBACK_COORDS: [number, number] = [18.5204, 73.8567];

/**
 * Exact WGS-84 great-circle distance in meters between two [lat, lng] coordinates.
 */
export function haversineDistanceMeters(
  a: [number, number],
  b: [number, number]
): number {
  const R = 6371000;
  const phi1 = (a[0] * Math.PI) / 180;
  const phi2 = (b[0] * Math.PI) / 180;
  const dPhi = ((b[0] - a[0]) * Math.PI) / 180;
  const dLambda = ((b[1] - a[1]) * Math.PI) / 180;

  const sinDPhi = Math.sin(dPhi / 2);
  const sinDLambda = Math.sin(dLambda / 2);
  const h =
    sinDPhi * sinDPhi +
    Math.cos(phi1) * Math.cos(phi2) * sinDLambda * sinDLambda;

  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}

/**
 * Returns true strictly when current coordinates are more than `thresholdMeters` away from `anchor`.
 */
export function hasMovedBeyondMeters(
  anchor: [number, number] | null | undefined,
  current: [number, number] | null | undefined,
  thresholdMeters: number = DEFAULT_MOVEMENT_THRESHOLD_METERS
): boolean {
  if (!anchor || !current) return Boolean(current && !anchor);
  return haversineDistanceMeters(anchor, current) > thresholdMeters;
}

/**
 * Anchors coordinates so downstream effects/computations only update after the
 * user has moved strictly beyond `thresholdMeters` (default 500m).
 */
export function useMovementThresholdCoords(
  coords?: [number, number],
  thresholdMeters: number = DEFAULT_MOVEMENT_THRESHOLD_METERS
): [number, number] {
  const [anchored, setAnchored] = useState<[number, number]>(
    coords ?? FALLBACK_COORDS
  );
  const anchorRef = useRef<[number, number]>(anchored);

  useEffect(() => {
    if (!coords) return;
    if (hasMovedBeyondMeters(anchorRef.current, coords, thresholdMeters)) {
      const next: [number, number] = [coords[0], coords[1]];
      anchorRef.current = next;
      setAnchored(next);
    }
  }, [coords?.[0], coords?.[1], thresholdMeters]);

  return anchored;
}
