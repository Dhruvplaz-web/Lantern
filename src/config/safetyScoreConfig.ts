/**
 * Single configuration for Lantern's route safety score.
 *
 * These weights and thresholds are a starting design choice — NOT proven safety science.
 * Keep all scoring parameters here so they can be inspected and calibrated from trip feedback.
 */
export const SAFETY_SCORE_CONFIG = {
  /** Sample interval along each candidate route polyline (meters). */
  sampleIntervalMeters: 25,
  /** Maximum perpendicular distance from a route sample to an OSM way (meters). */
  wayMatchMaxDistanceMeters: 15,
  /** Maximum undirected heading difference between route and matched OSM way (degrees). */
  wayMatchMaxAngleDegrees: 45,
  /** Radius for "near a place open now" (meters). */
  openPlaceRadiusMeters: 120,
  /** Radius for "within 500 m of police or hospital" (meters). */
  emergencyRadiusMeters: 500,
  /** Minimum fraction of route length with known lit=yes/no before a numeric score is shown. */
  minLitKnownShare: 0.5,
  /** Starting weights (sum = 1.0). Design choice, not empirical safety science. */
  weights: {
    litKnownShare: 0.45,
    openPlaceShare: 0.25,
    emergencyShare: 0.20,
    mainRoadShare: 0.10,
  },
  /** OSM highway values counted as main roads. */
  mainRoadTypes: new Set<string>([
    'motorway',
    'motorway_link',
    'trunk',
    'trunk_link',
    'primary',
    'primary_link',
    'secondary',
    'secondary_link',
    'tertiary',
    'tertiary_link',
  ]),
} as const;
