import { describe, it, expect, afterEach, vi } from 'vitest';
import { bleHardwareBridge, KAVACH_CHAR_PANIC_UUID, KAVACH_CHAR_HEARTBEAT_UUID } from '../src/services/bleHardwareBridge';

function fakeCharm() {
  const handlers: Record<string, (e: any) => void> = {};
  const service = {
    getCharacteristic: async (uuid: string) => ({
      addEventListener: (_: string, h: (e: any) => void) => { handlers[uuid] = h; },
      startNotifications: async () => {},
    }),
  };
  vi.stubGlobal('navigator', { bluetooth: { requestDevice: async () => ({ gatt: { connect: async () => ({ getPrimaryService: async () => service }) } }) } });
  return (uuid: string, n: number) => handlers[uuid]({ target: { value: new DataView(new Uint8Array([n]).buffer) } });
}

describe('Kavach charm notifications', () => {
  afterEach(() => { bleHardwareBridge.disconnectCharm(); vi.unstubAllGlobals(); vi.useRealTimers(); });

  it('raises SOS when the real device button is pressed', async () => {
    const send = fakeCharm();
    const seen: string[] = [];
    const off = bleHardwareBridge.addAlertListener(t => seen.push(t));
    expect(await bleHardwareBridge.connectCharm()).toBe(true);
    send(KAVACH_CHAR_PANIC_UUID, 1);
    expect(seen).toEqual(['hardware_squeeze_sos']);
    off();
  });

  it('alerts when a real device heartbeat stops, and not while it continues', async () => {
    vi.useFakeTimers();
    const send = fakeCharm();
    const seen: string[] = [];
    const off = bleHardwareBridge.addAlertListener(t => seen.push(t));
    await bleHardwareBridge.connectCharm();
    for (let i = 0; i < 8; i++) { vi.advanceTimersByTime(1000); send(KAVACH_CHAR_HEARTBEAT_UUID, i); }
    expect(seen).toEqual([]);
    vi.advanceTimersByTime(8000);
    expect(seen).toEqual(['hostile_decoupling']);
    off();
  });
});
