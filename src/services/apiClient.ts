import { SafeHaven, CitizenReport, SafeHavenType } from '../types/routing';
import { auth, isFirebaseConfigured } from '../config/firebase';
import { PUNE_SAFE_HAVENS } from '../data/safeHavens';
import { getKnownSafeHavensSync } from './liveShelterService';
import { PUNE_DARK_SPOTS } from '../data/civicAdminData';

const API_BASE = (import.meta as any).env?.VITE_API_URL || 
  (typeof window !== 'undefined' && window.location.origin ? `${window.location.origin}/api` : 'http://localhost:8000/api');

export interface ScadaFeederTelemetry {
  feederId: string;
  substationName: string;
  circuitCode: string;
  status: 'ONLINE' | 'FAULT' | 'OFFLINE' | 'SCHEDULED_OFF';
  currentDrawAmps: number;
  voltageVolts: number;
  lumensUtilizationPct: number;
  activeLampCount: number;
  failedLampCount: number;
  lastHeartbeat: string;
  coordinates: [number, number];
}

export interface ScadaGrievanceResponse {
  success: boolean;
  ticket_id: string;
  department: string;
  sla_resolution_target_hours: number;
  assigned_substation: string;
  status: string;
  coordinates: [number, number];
}

export const apiClient = {
  /**
   * Fetch verified 24/7 Safe Haven refuges with optional proximity ordering
   */
  async getSafeHavens(
    coords?: [number, number],
    typeFilter?: SafeHavenType | 'all'
  ): Promise<SafeHaven[]> {
    try {
      const url = new URL(`${API_BASE}/safe-havens`);
      if (coords) {
        url.searchParams.set('lat', coords[0].toString());
        url.searchParams.set('lon', coords[1].toString());
      }
      if (typeFilter && typeFilter !== 'all') {
        url.searchParams.set('type', typeFilter);
      }

      const res = await fetch(url.toString(), { signal: AbortSignal.timeout(3000) });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.havens) && data.havens.length > 0) {
          return data.havens;
        }
      }
    } catch {
      // Graceful offline fallback
    }

    // Local in-memory fallback
    const activeHavens = getKnownSafeHavensSync(coords);
    let havens = activeHavens.length > 0 ? [...activeHavens] : [...PUNE_SAFE_HAVENS];
    if (typeFilter && typeFilter !== 'all') {
      havens = havens.filter(h => h.type === typeFilter);
    }
    return havens;
  },

  /**
   * Submit citizen safety audit report
   */
  async submitCitizenReport(report: CitizenReport): Promise<boolean> {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (isFirebaseConfigured && auth?.currentUser) {
        const token = await auth.currentUser.getIdToken().catch(() => null);
        if (token) headers.Authorization = `Bearer ${token}`;
      }
      const res = await fetch(`${API_BASE}/reports`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          title: report.title,
          category: report.category,
          urgency: report.urgency,
          description: report.description,
          photoUrl: report.photoUrl,
          coordinates: report.coordinates
        }),
        signal: AbortSignal.timeout(4000)
      });
      return res.ok;
    } catch {
      return false;
    }
  },

  /**
   * Fetch crowdsourced citizen reports
   */
  async getCitizenReports(): Promise<CitizenReport[]> {
    try {
      const res = await fetch(`${API_BASE}/reports`, { signal: AbortSignal.timeout(3000) });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.reports)) {
          return data.reports;
        }
      }
    } catch {
      // Offline fallback
    }
    return [];
  },

  /**
   * Fetch verified municipal dark spots (never returns Pune dark spots for non-Pune cities)
   */
  async getDarkSpots(coords?: [number, number]) {
    try {
      const res = await fetch(`${API_BASE}/dark-spots`, { signal: AbortSignal.timeout(3000) });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.dark_spots)) {
          return data.dark_spots;
        }
      }
    } catch {
      // Offline: only allow Pune seed when coordinates are inside Pune bounds
    }
    const isNearPune = Boolean(coords && coords[0] >= 18.2 && coords[0] <= 18.9 && coords[1] >= 73.5 && coords[1] <= 74.2);
    return isNearPune ? PUNE_DARK_SPOTS : [];
  },

  /**
   * Fetch live PMC SCADA streetlight feeders
   */
  async getScadaFeeders(): Promise<ScadaFeederTelemetry[]> {
    try {
      const res = await fetch(`${API_BASE}/scada/feeders`, { signal: AbortSignal.timeout(3000) });
      if (res.ok) {
        const data = await res.json();
        return data.feeders || [];
      }
    } catch {
      // Fallback
    }
    return [];
  },

  /**
   * Auto-dispatch PMC SCADA grievance ticket for outages
   */
  async dispatchScadaGrievance(
    coordinates: [number, number],
    category: string,
    description: string,
    feederId?: string
  ): Promise<ScadaGrievanceResponse | null> {
    try {
      const res = await fetch(`${API_BASE}/scada/grievance`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          coordinates,
          category,
          description,
          feeder_id: feederId
        }),
        signal: AbortSignal.timeout(4000)
      });
      if (res.ok) {
        return await res.json();
      }
    } catch {
      // Fallback
    }
    return null;
  }
};
