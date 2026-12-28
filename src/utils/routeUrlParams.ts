import type { TravelProfile } from '../types/routing';

export interface ParsedRouteUrlParams {
  originParam: string | null;
  destParam: string | null;
  profileParam: TravelProfile;
}

const VALID_PROFILES: TravelProfile[] = ['pedestrian', 'two_wheeler', 'four_wheeler'];

const MODE_ALIASES: Record<string, TravelProfile> = {
  walk: 'pedestrian',
  walking: 'pedestrian',
  foot: 'pedestrian',
  pedestrian: 'pedestrian',
  bike: 'two_wheeler',
  scooter: 'two_wheeler',
  two_wheeler: 'two_wheeler',
  car: 'four_wheeler',
  drive: 'four_wheeler',
  driving: 'four_wheeler',
  four_wheeler: 'four_wheeler',
};

/**
 * Parses deep-link route parameters, supporting both canonical (?origin=&dest=&profile=)
 * and short share/QA links (?from=lat,lng&to=lat,lng&mode=pedestrian|walk|bike|car).
 */
export function parseRouteUrlParams(search: string): ParsedRouteUrlParams {
  const params = new URLSearchParams(search);
  const originParam = params.get('origin') || params.get('from');
  const destParam = params.get('dest') || params.get('to');

  const rawProfile = (params.get('profile') || params.get('mode') || '').trim().toLowerCase();
  const mapped = MODE_ALIASES[rawProfile];
  const profileParam: TravelProfile =
    mapped || (VALID_PROFILES.includes(rawProfile as TravelProfile) ? (rawProfile as TravelProfile) : 'pedestrian');

  return { originParam, destParam, profileParam };
}
