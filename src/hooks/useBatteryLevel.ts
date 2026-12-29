import { useEffect, useState } from 'react';
import type { SafeHaven } from '../types/routing';
import { isEligibleSafetyShelter } from '../services/liveShelterService';

export interface BatteryStatus {
  supported: boolean;
  /** Fraction between 0 and 1, or null when the browser omits Battery Status API. */
  level: number | null;
  charging: boolean | null;
  isLow: boolean;
}

interface BatteryManagerLike extends EventTarget {
  level: number;
  charging: boolean;
}

const UNKNOWN_BATTERY: BatteryStatus = {
  supported: false,
  level: null,
  charging: null,
  isLow: false,
};

export function isBatteryLow(level: number | null, threshold = 0.2): boolean {
  return typeof level === 'number' && Number.isFinite(level) && level >= 0 && level <= threshold;
}

/**
 * Strictly feature-detected wrapper around `navigator.getBattery()`.
 * iOS Safari and Firefox omit this API — return `supported: false, level: null`
 * without errors or fabricated percentages.
 */
export function useBatteryLevel(lowThreshold = 0.2): BatteryStatus {
  const [status, setStatus] = useState<BatteryStatus>(UNKNOWN_BATTERY);

  useEffect(() => {
    if (typeof navigator === 'undefined') return;
    const nav = navigator as Navigator & { getBattery?: () => Promise<BatteryManagerLike> };
    if (typeof nav.getBattery !== 'function') return;

    let active = true;
    let manager: BatteryManagerLike | null = null;

    const update = () => {
      if (!active || !manager) return;
      const lvl = Number.isFinite(manager.level) ? Math.min(1, Math.max(0, manager.level)) : null;
      const chg = typeof manager.charging === 'boolean' ? manager.charging : null;
      setStatus({
        supported: lvl !== null,
        level: lvl,
        charging: chg,
        isLow: isBatteryLow(lvl, lowThreshold),
      });
    };

    nav
      .getBattery()
      .then((b) => {
        if (!active || !b) return;
        manager = b;
        update();
        b.addEventListener?.('levelchange', update);
        b.addEventListener?.('chargingchange', update);
      })
      .catch(() => {
        if (active) setStatus(UNKNOWN_BATTERY);
      });

    return () => {
      active = false;
      if (manager) {
        manager.removeEventListener?.('levelchange', update);
        manager.removeEventListener?.('chargingchange', update);
      }
    };
  }, [lowThreshold]);

  return status;
}

export interface NearestHelpPoint {
  id: string;
  name: string;
  type: SafeHaven['type'];
  distanceMeters: number;
  confirmationStatus?: SafeHaven['confirmationStatus'];
  isEmergency?: boolean;
}

const EARTH_RADIUS_M = 6_371_000;

function haversineMeters(a: [number, number], b: [number, number]): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b[0] - a[0]);
  const dLon = toRad(b[1] - a[1]);
  const lat1 = toRad(a[0]);
  const lat2 = toRad(b[0]);
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Finds the closest eligible mapped help point (zero extra network calls).
 * Reuses `isEligibleSafetyShelter` so closed clinics, hostels, guest houses,
 * and worship places are never suggested as late-night emergency stops.
 * Returns null if no eligible havens or position are available so the HUD
 * falls back honestly to "Emergency: Call 112".
 */
export function findNearestHelpPoint(
  origin: [number, number] | undefined,
  havens: SafeHaven[] | undefined
): NearestHelpPoint | null {
  if (!origin || !havens || havens.length === 0) return null;
  if (!Number.isFinite(origin[0]) || !Number.isFinite(origin[1])) return null;

  let best: NearestHelpPoint | null = null;
  for (const h of havens) {
    if (!h.coordinates || !isEligibleSafetyShelter(h)) continue;
    const [lat, lon] = h.coordinates;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const dist = haversineMeters(origin, h.coordinates);
    if (!best || dist < best.distanceMeters) {
      best = {
        id: h.id,
        name: h.name || h.type.replace(/_/g, ' '),
        type: h.type,
        distanceMeters: Math.round(dist),
        confirmationStatus: h.confirmationStatus,
        isEmergency: h.isEmergency,
      };
    }
  }
  return best;
}

export function formatShortDistance(meters: number): string {
  if (meters < 1000) return `${Math.max(10, Math.round(meters / 10) * 10)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}
