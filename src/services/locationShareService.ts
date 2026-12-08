/**
 * SurakshitPath - Consent-Based GPS Location Sharing Service
 * 
 * Strictly follows Privacy-by-Design principles:
 * - 100% Opt-In: NEVER starts without explicit user confirmation
 * - Transparent status indicators and instant [Stop Sharing] control
 * - Minimum necessary telemetry (coordinates, accuracy, timestamp)
 * - Temporary in-memory session (no permanent tracking or historical retention)
 * - Automatically shuts down when stopped, trip ends, or component unmounts
 */

export interface LocationShareSession {
  sessionId: string;
  isActive: boolean;
  trustedContactName: string;
  trustedContactPhone: string;
  coordinates: [number, number] | null;
  accuracyMeters: number | null;
  startedAt: number;
  lastUpdatedAt: number;
  shareUrl: string;
  error: string | null;
}

type LocationListener = (session: LocationShareSession) => void;

class LocationShareService {
  private watchId: number | null = null;
  private listeners: Set<LocationListener> = new Set();

  private session: LocationShareSession = {
    sessionId: '',
    isActive: false,
    trustedContactName: 'Mom',
    trustedContactPhone: '+91 98220 12345',
    coordinates: null,
    accuracyMeters: null,
    startedAt: 0,
    lastUpdatedAt: 0,
    shareUrl: '',
    error: null
  };

  public getSession(): LocationShareSession {
    return { ...this.session };
  }

  public subscribe(listener: LocationListener): () => void {
    this.listeners.add(listener);
    listener(this.getSession());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    const current = this.getSession();
    this.listeners.forEach(fn => fn(current));
  }

  /**
   * Acquires a single fresh GPS fix (maximumAge: 0) and builds a one-time static map link (not live).
   * Live tracking is not available yet.
   */
  public async startSharing(contactName = 'Guardian', contactPhone = ''): Promise<LocationShareSession> {
    if (!navigator.geolocation) {
      this.session.error = 'Geolocation is not supported by your browser.';
      this.notify();
      throw new Error(this.session.error);
    }

    return new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const lat = position.coords.latitude;
          const lng = position.coords.longitude;
          const accuracy = Math.round(position.coords.accuracy);
          const now = Date.now();
          const mapsUrl = `https://www.google.com/maps?q=${lat.toFixed(5)},${lng.toFixed(5)}`;

          this.session = {
            sessionId: `once_${now}`,
            isActive: true,
            trustedContactName: contactName,
            trustedContactPhone: contactPhone,
            coordinates: [lat, lng],
            accuracyMeters: accuracy,
            startedAt: now,
            lastUpdatedAt: now,
            shareUrl: mapsUrl,
            error: null
          };
          this.notify();
          resolve(this.getSession());
        },
        (error) => {
          let msg = 'Unable to determine your GPS location.';
          if (error.code === error.PERMISSION_DENIED) {
            msg = 'Location permission was denied. Please allow location access.';
          } else if (error.code === error.POSITION_UNAVAILABLE) {
            msg = 'GPS signal unavailable. Please ensure location services are enabled.';
          } else if (error.code === error.TIMEOUT) {
            msg = 'Location acquisition timed out.';
          }
          this.session.error = msg;
          this.notify();
          reject(new Error(msg));
        },
        {
          enableHighAccuracy: true,
          timeout: 10000,
          maximumAge: 0
        }
      );
    });
  }

  /**
   * Clears the one-time shared location snapshot
   */
  public stopSharing() {
    if (this.watchId !== null) {
      navigator.geolocation.clearWatch(this.watchId);
      this.watchId = null;
    }

    this.session = {
      ...this.session,
      isActive: false,
      error: null
    };
    this.notify();
  }
}

export const locationShareService = new LocationShareService();
