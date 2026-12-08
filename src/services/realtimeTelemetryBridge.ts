/**
 * Lantern - telemetry bridge.
 * - SOS packets are delivered to guardians via the active live share (api/live_share.py).
 * - BroadcastChannel syncs other Lantern tabs on the same device only.
 */
import { locationShareService } from './locationShareService';

export interface LiveTelemetryPacket {
  tripId: string;
  type: 'TELEMETRY_UPDATE' | 'EMERGENCY_SOS' | 'RIDE_SHIELD';
  commuterName: string;
  coordinates: [number, number];
  speedKmh: number;
  batteryPercent?: number; // only a real reading; omitted when unknown
  crossTrackMeters: number;
  isDeviated: boolean;
  isStationary: boolean;
  activeRouteName: string;
  activeRouteCoordinates?: [number, number][];
  progressPercent: number;
  isSilentDuress?: boolean;
  emergencyReason?: string;
  timestamp: number;
  rideShieldData?: {
    commuterName: string;
    vehicleNumber: string;
    vehicleType: string;
    destination: string;
    timestamp: number;
  };
}

export type TelemetryPacketListener = (packet: LiveTelemetryPacket) => void;

class RealtimeTelemetryBridge {
  private localChannel: BroadcastChannel | null = null;
  private activeEventSource: EventSource | null = null;
  private listeners: Set<TelemetryPacketListener> = new Set();
  private lastCachedPacket: LiveTelemetryPacket | null = null;

  constructor() {
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      try {
        this.localChannel = new BroadcastChannel('surakshit_emergency_stream');
        this.localChannel.onmessage = (event) => {
          if (event.data && typeof event.data === 'object') {
            this.notifyListeners(event.data as LiveTelemetryPacket);
          }
        };
      } catch (e) {
        console.warn('[RealtimeBridge] BroadcastChannel unavailable:', e);
      }
    }
  }

  /**
   * Delivers an SOS to guardians through the active live share (if the commuter is sharing).
   * Routine telemetry is sent by locationShareService itself. Nothing is broadcast publicly;
   * without an active share this honestly reports "not delivered".
   */
  public async publishTelemetry(
    packet: LiveTelemetryPacket,
    _force: boolean = false
  ): Promise<{ delivered: boolean; reason: string }> {
    if (packet.type !== 'EMERGENCY_SOS') {
      return { delivered: false, reason: 'routine updates are sent by live sharing' };
    }
    if (!locationShareService.getSession().isActive) {
      return { delivered: false, reason: 'no active live share' };
    }
    const ok = await locationShareService.setSos(true);
    return ok
      ? { delivered: true, reason: 'SOS shown on your guardian\'s live tracking page' }
      : { delivered: false, reason: 'could not reach the server' };
  }

  /**
   * Temporary shutdown: ntfy.sh SSE subscription removed.
   */
  public subscribeToTrip(_tripId: string, _listener: TelemetryPacketListener): () => void {
    this.disconnectCloudStream();
    return () => {};
  }

  private disconnectCloudStream(): void {
    if (this.activeEventSource) {
      this.activeEventSource.close();
      this.activeEventSource = null;
    }
  }

  private notifyListeners(packet: LiveTelemetryPacket): void {
    for (const listener of this.listeners) {
      try {
        listener(packet);
      } catch (err) {
        console.warn('[RealtimeBridge] Error in listener:', err);
      }
    }
  }

  public getCachedPacket(): LiveTelemetryPacket | null {
    return this.lastCachedPacket;
  }
}

export const realtimeTelemetry = new RealtimeTelemetryBridge();
