import { describe, it, expect, afterEach } from 'vitest';
import { bleHardwareBridge } from '../src/services/bleHardwareBridge';

describe('Batch 1C — Honest BLE pairing & explicit simulation opt-in', () => {
  afterEach(() => {
    bleHardwareBridge.disconnectCharm();
  });

  it('connectCharm returns false and stays disconnected when Web Bluetooth is unavailable (F-S18)', async () => {
    const paired = await bleHardwareBridge.connectCharm();
    const telemetry = bleHardwareBridge.getTelemetry();

    expect(paired).toBe(false);
    expect(telemetry.isConnected).toBe(false);
    expect(telemetry.isSimulated).toBe(false);
    expect(telemetry.connectionError).toContain('Not connected');
  });

  it('connectSimulatedCharm enables simulation only on explicit opt-in with isSimulated=true (F-S18)', () => {
    const started = bleHardwareBridge.connectSimulatedCharm();
    const telemetry = bleHardwareBridge.getTelemetry();

    expect(started).toBe(true);
    expect(telemetry.isConnected).toBe(true);
    expect(telemetry.isSimulated).toBe(true);
  });
});
