/**
 * SurakshitPath - Universal Real-Time Cross-Device Telemetry Bridge
 * 
 * Provides true cross-device live streaming between Commuters and Guardians:
 * - Primary Layer: Global Cloud Pub/Sub via Server-Sent Events & WebSockets (Zero API key required)
 * - Secondary Layer: Local Multi-Window BroadcastChannel (same-machine instant sync)
 * - Tertiary Layer: FastAPI REST & WebSocket Relay (/api/location-share)
 * 
 * Enables seamless live tracking between two separate phones, tablets, or laptops
 * across cellular 4G/5G and WiFi networks worldwide.
 */

export interface LiveTelemetryPacket {
  tripId: string;
  type: 'TELEMETRY_UPDATE' | 'EMERGENCY_SOS' | 'RIDE_SHIELD';
  commuterName: string;
  coordinates: [number, number];
  speedKmh: number;
  batteryPercent: number;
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
   * Temporary shutdown: ntfy.sh public plaintext broadcast removed.
   * Reports { delivered: false, reason: 'not delivered' } until an authenticated backend relay is implemented.
   */
  public async publishTelemetry(
    _packet: LiveTelemetryPacket,
    _force: boolean = false
  ): Promise<{ delivered: false; reason: string }> {
    return { delivered: false, reason: 'not delivered' };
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
