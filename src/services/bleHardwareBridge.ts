/**
 * Lantern - Lantern Kavach charm Hardware Bridge
 * Bluetooth Low Energy (BLE) Gatt Client, Rolling Heartbeat Interlock,
 * Ambient Lux Sensor Stream & Hostile Decoupling Trigger
 */

export interface KavachTelemetry {
  isConnected: boolean;
  isSimulated: boolean;
  connectionError?: string;
  batteryPercent: number;
  ambientLux: number;
  lastHeartbeatTime: number;
  rssiDbm: number;
  firmwareVersion: string;
  isHostileDecoupled: boolean;
}

export type KavachAlertCallback = (type: 'hostile_decoupling' | 'hardware_squeeze_sos' | 'dark_corridor_detected', data?: any) => void;

// Custom 128-bit Bluetooth SIG UUID definitions for Lantern Kavach firmware (must match device)
export const KAVACH_SERVICE_UUID = '0000fa10-0000-1000-8000-00805f9b34fb';
export const KAVACH_CHAR_HEARTBEAT_UUID = '0000fa11-0000-1000-8000-00805f9b34fb';
export const KAVACH_CHAR_LUX_UUID = '0000fa12-0000-1000-8000-00805f9b34fb';
export const KAVACH_CHAR_DECOUPLING_UUID = '0000fa13-0000-1000-8000-00805f9b34fb';
export const KAVACH_CHAR_PANIC_UUID = '0000fa14-0000-1000-8000-00805f9b34fb';

class BleHardwareBridge {
  private telemetry: KavachTelemetry = {
    isConnected: false,
    isSimulated: false,
    batteryPercent: 0,
    ambientLux: 45,
    lastHeartbeatTime: 0,
    rssiDbm: 0,
    firmwareVersion: 'v1.0.4-PROD',
    isHostileDecoupled: false
  };

  private alertListeners: KavachAlertCallback[] = [];
  private heartbeatInterval: ReturnType<typeof setInterval> | null = null;
  private watchdogCheckInterval: ReturnType<typeof setInterval> | null = null;

  public getTelemetry(): KavachTelemetry {
    return { ...this.telemetry };
  }

  public addAlertListener(cb: KavachAlertCallback): () => void {
    this.alertListeners.push(cb);
    return () => {
      this.alertListeners = this.alertListeners.filter(l => l !== cb);
    };
  }

  private dispatchAlert(type: 'hostile_decoupling' | 'hardware_squeeze_sos' | 'dark_corridor_detected', data?: any) {
    for (const listener of this.alertListeners) {
      listener(type, data);
    }
  }

  /**
   * Pair and establish connection to Lantern Kavach charm via Web Bluetooth.
   * Never silently falls back to simulation if pairing fails or Web Bluetooth is unsupported.
   */
  public async connectCharm(): Promise<boolean> {
    if (typeof navigator === 'undefined' || !('bluetooth' in navigator)) {
      this.telemetry.isConnected = false;
      this.telemetry.isSimulated = false;
      this.telemetry.connectionError = 'Not connected: Web Bluetooth is not supported on this browser or device.';
      return false;
    }

    try {
      const device = await (navigator as any).bluetooth.requestDevice({
        filters: [{ namePrefix: 'KAVACH-' }],
        optionalServices: [KAVACH_SERVICE_UUID]
      });
      const server = await device.gatt?.connect();
      if (server) {
        await this.subscribe(server);
        this.telemetry.isConnected = true;
        this.telemetry.isSimulated = false;
        this.telemetry.isHostileDecoupled = false;
        this.telemetry.connectionError = undefined;
        this.telemetry.lastHeartbeatTime = Date.now();
        this.startHeartbeatWatchdog();
        return true;
      }
      this.telemetry.isConnected = false;
      this.telemetry.isSimulated = false;
      this.telemetry.connectionError = 'Not connected: GATT server connection failed.';
      return false;
    } catch (err) {
      this.telemetry.isConnected = false;
      this.telemetry.isSimulated = false;
      this.telemetry.connectionError =
        err instanceof Error ? `Not connected: ${err.message}` : 'Not connected: Bluetooth pairing failed or was cancelled.';
      return false;
    }
  }

  /** Listen to the charm. Throws if a characteristic is missing, so pairing fails visibly. */
  private async subscribe(server: any): Promise<void> {
    const service = await server.getPrimaryService(KAVACH_SERVICE_UUID);
    const listen = async (uuid: string, onValue: (v: DataView) => void) => {
      const c = await service.getCharacteristic(uuid);
      c.addEventListener('characteristicvaluechanged', (e: any) => {
        if (this.telemetry.isConnected) onValue(e.target.value);
      });
      await c.startNotifications();
    };
    await listen(KAVACH_CHAR_HEARTBEAT_UUID, () => { this.telemetry.lastHeartbeatTime = Date.now(); });
    await listen(KAVACH_CHAR_PANIC_UUID, v => {
      if (v.getUint8(0) === 1) this.dispatchAlert('hardware_squeeze_sos', { timestamp: Date.now() });
    });
    await listen(KAVACH_CHAR_DECOUPLING_UUID, v => {
      if (v.getUint8(0) !== 1 || this.telemetry.isHostileDecoupled) return;
      this.telemetry.isHostileDecoupled = true;
      this.dispatchAlert('hostile_decoupling', {
        source: 'clasp_opened',
        reason: 'Breakaway clasp opened'
      });
    });
  }

  /**
   * Explicit opt-in demo simulation mode. Clearly flagged as isSimulated = true.
   */
  public connectSimulatedCharm(): boolean {
    this.telemetry.isConnected = true;
    this.telemetry.isSimulated = true;
    this.telemetry.isHostileDecoupled = false;
    this.telemetry.connectionError = undefined;
    this.telemetry.lastHeartbeatTime = Date.now();
    this.telemetry.batteryPercent = 92;
    this.telemetry.rssiDbm = -52;
    this.startHeartbeatWatchdog();
    return true;
  }

  /**
   * Disconnect charm safely (authorized user detachment)
   */
  public disconnectCharm(): void {
    this.telemetry.isConnected = false;
    this.telemetry.isSimulated = false;
    this.telemetry.connectionError = undefined;
    if (this.heartbeatInterval) clearInterval(this.heartbeatInterval);
    if (this.watchdogCheckInterval) clearInterval(this.watchdogCheckInterval);
    this.heartbeatInterval = null;
    this.watchdogCheckInterval = null;
  }

  /**
   * Continuous Rolling Heartbeat and Hostile Decoupling Watchdog
   */
  private startHeartbeatWatchdog(): void {
    if (this.heartbeatInterval) clearInterval(this.heartbeatInterval);
    if (this.watchdogCheckInterval) clearInterval(this.watchdogCheckInterval);

    // 1. Periodic rolling heartbeat received from Kavach micro-controller (nRF52840)
    this.heartbeatInterval = setInterval(() => {
      // A real charm's heartbeat comes only from its notifications
      if (this.telemetry.isConnected && this.telemetry.isSimulated) {
        this.telemetry.lastHeartbeatTime = Date.now();
        // Fluctuate RSSI slightly to reflect real physical RF propagation
        this.telemetry.rssiDbm = -50 + Math.floor(Math.random() * 8) - 4;
      }
    }, 1000);

    // 2. Watchdog Interlock: If heartbeat halts for > 5000ms (out of range or flat battery),
    // report connection lost so the app asks "Are you safe?" before raising SOS.
    this.watchdogCheckInterval = setInterval(() => {
      if (this.telemetry.isConnected && !this.telemetry.isHostileDecoupled) {
        const elapsedSinceHeartbeat = Date.now() - this.telemetry.lastHeartbeatTime;
        if (elapsedSinceHeartbeat > 5000) {
          this.telemetry.isHostileDecoupled = true;
          this.telemetry.isConnected = false;
          this.dispatchAlert('hostile_decoupling', {
            source: 'connection_lost',
            reason: 'Connection to your Kavach was lost',
            lastHeartbeat: this.telemetry.lastHeartbeatTime,
            rssi: this.telemetry.rssiDbm
          });
        }
      }
    }, 1500);
  }

  /**
   * Simulate a breakaway clasp opening (for testing & demonstration)
   */
  public simulateHostileDecoupling(): void {
    this.telemetry.isHostileDecoupled = true;
    this.telemetry.isConnected = false;
    this.dispatchAlert('hostile_decoupling', {
      source: 'clasp_opened',
      lastHeartbeat: this.telemetry.lastHeartbeatTime,
      reason: 'Breakaway clasp opened'
    });
  }

  /**
   * Simulate silent lost BLE heartbeat (triggers 15s "Are you safe?" check-in)
   */
  public simulateConnectionLost(): void {
    this.telemetry.isHostileDecoupled = true;
    this.telemetry.isConnected = false;
    this.dispatchAlert('hostile_decoupling', {
      source: 'connection_lost',
      lastHeartbeat: this.telemetry.lastHeartbeatTime,
      reason: 'Connection to your Kavach was lost'
    });
  }

  /**
   * Simulate discreet hardware squeeze panic button pressed on the charm
   */
  public simulateHardwareSqueezeSos(): void {
    this.dispatchAlert('hardware_squeeze_sos', {
      timestamp: Date.now(),
      pressureThresholdExceeded: true
    });
  }

  /**
   * Update ambient light sensor value (from hardware or test slider)
   */
  public setAmbientLux(lux: number): void {
    this.telemetry.ambientLux = lux;
    if (lux < 5) {
      this.dispatchAlert('dark_corridor_detected', { lux });
    }
  }
}

export const bleHardwareBridge = new BleHardwareBridge();
