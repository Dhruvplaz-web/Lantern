/**
 * Extended Kalman Filter (EKF) for Smartphone GPS Smoothing in Urban Canyons.
 * 
 * Mitigates multipath reflections, tall building shadows, and accelerometer drift
 * along Pune's arterial corridors (e.g. NH-48 flyovers and Baner high-rises),
 * preventing false-positive deviation alarms.
 */

/**
 * Extended Kalman Filter (EKF) for Smartphone GNSS/Inertial Smoothing in Urban Canyons.
 * 
 * Mitigates multipath reflections, tall building shadows, and accelerometer drift
 * along arterial corridors, preventing false-positive deviation alarms.
 * Supports second-order kinematic acceleration state fusion and cross-track telemetry evaluation.
 */

export interface InertialMeasurement {
  ax: number; // m/s² lateral
  ay: number; // m/s² longitudinal
  az?: number;
  gyroRateDegSec?: number;
}

export interface EKFUpdateResult {
  smoothedCoords: [number, number];
  speedKmh: number;
  isSmoothed: boolean;
  accuracyEstimateMeters: number;
}

export interface CrossTrackMetrics {
  crossTrackDistanceMeters: number;
  alongTrackProgressFraction: number;
  nearestSegmentIndex: number;
  closestProjectionPoint: [number, number];
}

export class TelematicsKalmanFilter {
  // State: [lat, lng, v_lat, v_lng]
  private lat: number;
  private lng: number;
  private vLat: number = 0;
  private vLng: number = 0;

  // Estimation error covariance
  private pLat: number = 1.0;
  private pLng: number = 1.0;

  // Process noise (variance of acceleration disturbance)
  private readonly q: number = 0.000008;

  // Measurement noise base (GPS accuracy in meters converted to deg sq)
  private readonly r: number = 0.000045;

  private lastTimestampMs: number;

  constructor(initialCoords: [number, number]) {
    this.lat = initialCoords[0];
    this.lng = initialCoords[1];
    this.lastTimestampMs = Date.now();
  }

  /**
   * Updates state with new raw GPS measurement and optional inertial accelerometer data
   */
  public update(
    rawCoords: [number, number],
    accuracyMeters: number = 12,
    inertial?: InertialMeasurement
  ): EKFUpdateResult {
    const now = Date.now();
    const dt = Math.max(0.1, Math.min(5.0, (now - this.lastTimestampMs) / 1000)); // clamp dt to sensible bounds
    this.lastTimestampMs = now;

    // Convert inertial acceleration (m/s²) to deg/s² if available
    const aLatDeg = inertial ? (inertial.ay / 111000) : 0;
    const aLngDeg = inertial ? (inertial.ax / 105000) : 0;

    // 1. Time Update (Predict step with 2nd order kinematic projection)
    const predictedLat = this.lat + this.vLat * dt + 0.5 * aLatDeg * dt * dt;
    const predictedLng = this.lng + this.vLng * dt + 0.5 * aLngDeg * dt * dt;
    const predictedPLat = this.pLat + this.q * dt;
    const predictedPLng = this.pLng + this.q * dt;

    // Measurement noise dynamically scaled by GPS reported accuracy
    const measurementNoise = Math.max(this.r, (accuracyMeters / 111000) ** 2);

    // 2. Measurement Update (Correct step)
    const kalmanGainLat = predictedPLat / (predictedPLat + measurementNoise);
    const kalmanGainLng = predictedPLng / (predictedPLng + measurementNoise);

    const newLat = predictedLat + kalmanGainLat * (rawCoords[0] - predictedLat);
    const newLng = predictedLng + kalmanGainLng * (rawCoords[1] - predictedLng);

    // Update velocities with inertial blending
    const obsVLat = (newLat - this.lat) / dt;
    const obsVLng = (newLng - this.lng) / dt;
    this.vLat = inertial ? (obsVLat * 0.7 + (this.vLat + aLatDeg * dt) * 0.3) : obsVLat;
    this.vLng = inertial ? (obsVLng * 0.7 + (this.vLng + aLngDeg * dt) * 0.3) : obsVLng;

    // Update covariances
    this.pLat = (1 - kalmanGainLat) * predictedPLat;
    this.pLng = (1 - kalmanGainLng) * predictedPLng;

    this.lat = newLat;
    this.lng = newLng;

    // Speed in km/h from state velocities
    const vLatMps = this.vLat * 111000;
    const vLngMps = this.vLng * 105000;
    const speedMps = Math.sqrt(vLatMps * vLatMps + vLngMps * vLngMps);
    const speedKmh = Number((speedMps * 3.6).toFixed(1));

    const estAccuracyMeters = Number((Math.sqrt((this.pLat + this.pLng) / 2) * 111000).toFixed(1));

    return {
      smoothedCoords: [newLat, newLng],
      speedKmh: Math.min(120, speedKmh),
      isSmoothed: true,
      accuracyEstimateMeters: estAccuracyMeters
    };
  }

  /**
   * Evaluates orthogonal cross-track distance and progress along a corridor
   */
  public static computeCrossTrackMetrics(
    pos: [number, number], // [lat, lng]
    corridor: [number, number][] // array of [lat, lng]
  ): CrossTrackMetrics {
    if (!corridor || corridor.length < 2) {
      return { crossTrackDistanceMeters: 0, alongTrackProgressFraction: 0, nearestSegmentIndex: 0, closestProjectionPoint: pos };
    }

    let minDistanceMeters = Infinity;
    let nearestIndex = 0;
    let closestProjectionPoint: [number, number] = corridor[0];

    for (let i = 0; i < corridor.length - 1; i++) {
      const p1 = corridor[i];
      const p2 = corridor[i + 1];

      // Project pos onto line segment p1-p2 in flat projection (equirectangular)
      const x1 = p1[1] * 105000;
      const y1 = p1[0] * 111000;
      const x2 = p2[1] * 105000;
      const y2 = p2[0] * 111000;
      const px = pos[1] * 105000;
      const py = pos[0] * 111000;

      const dx = x2 - x1;
      const dy = y2 - y1;
      const lenSq = dx * dx + dy * dy;

      let u = 0;
      if (lenSq > 0.0001) {
        u = ((px - x1) * dx + (py - y1) * dy) / lenSq;
        u = Math.max(0, Math.min(1, u));
      }

      const projX = x1 + u * dx;
      const projY = y1 + u * dy;
      const dist = Math.sqrt((px - projX) ** 2 + (py - projY) ** 2);

      if (dist < minDistanceMeters) {
        minDistanceMeters = dist;
        nearestIndex = i;
        closestProjectionPoint = [projY / 111000, projX / 105000];
      }
    }

    const progressFraction = Math.min(1.0, Math.max(0, (nearestIndex + 0.5) / corridor.length));

    return {
      crossTrackDistanceMeters: Math.round(minDistanceMeters),
      alongTrackProgressFraction: Number(progressFraction.toFixed(3)),
      nearestSegmentIndex: nearestIndex,
      closestProjectionPoint
    };
  }

  public reset(coords: [number, number]) {
    this.lat = coords[0];
    this.lng = coords[1];
    this.vLat = 0;
    this.vLng = 0;
    this.pLat = 1.0;
    this.pLng = 1.0;
    this.lastTimestampMs = Date.now();
  }
}
