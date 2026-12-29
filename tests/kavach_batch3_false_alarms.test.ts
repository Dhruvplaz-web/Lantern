import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import {
  bleHardwareBridge,
  KAVACH_CHAR_DECOUPLING_UUID,
} from '../src/services/bleHardwareBridge';
import {
  KavachSosController,
  KAVACH_CONNECTION_LOST_SECONDS,
  KAVACH_COUNTDOWN_SECONDS,
  kavachSosController,
} from '../src/services/kavachSosController';
import { KavachSosOverlay } from '../src/components/Emergency/KavachSosOverlay';

async function flushMicrotasks() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function fakeCharm() {
  const handlers: Record<string, (e: any) => void> = {};
  const service = {
    getCharacteristic: async (uuid: string) => ({
      addEventListener: (_: string, h: (e: any) => void) => { handlers[uuid] = h; },
      startNotifications: async () => {},
    }),
  };
  vi.stubGlobal('navigator', {
    bluetooth: {
      requestDevice: async () => ({
        gatt: { connect: async () => ({ getPrimaryService: async () => service }) },
      }),
    },
  });
  return (uuid: string, n: number) => handlers[uuid]({ target: { value: new DataView(new Uint8Array([n]).buffer) } });
}

describe('Batch 3: fewer false alarms on lost connection vs opened clasp', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    kavachSosController.reset();
  });

  afterEach(() => {
    bleHardwareBridge.disconnectCharm();
    kavachSosController.reset();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('lost connection asks "Are you safe?" with a 15-second countdown before sending SOS', async () => {
    fakeCharm();
    const setSos = vi.fn(async () => true);
    const ctrl = new KavachSosController({ isActive: () => true, setSos }, () => true);
    const detach = ctrl.attachToBleBridge(bleHardwareBridge);

    await bleHardwareBridge.connectCharm();
    // Silence for > 5s triggers heartbeat watchdog -> connection_lost (15s countdown)
    vi.advanceTimersByTime(6500);
    expect(ctrl.getState().phase).toBe('countdown');
    expect(ctrl.getState().triggerKind).toBe('connection_lost');
    expect(ctrl.getState().secondsLeft).toBe(KAVACH_CONNECTION_LOST_SECONDS);
    expect(ctrl.getState().triggerReason).toBe('Connection to your Kavach was lost');
    expect(setSos).not.toHaveBeenCalled();

    // After 5s, must NOT have sent SOS yet (still 10s remaining)
    vi.advanceTimersByTime(5000);
    await flushMicrotasks();
    expect(ctrl.getState().phase).toBe('countdown');
    expect(ctrl.getState().secondsLeft).toBe(10);
    expect(setSos).not.toHaveBeenCalled();

    // After remaining 10s, enters Batch 1 send flow
    vi.advanceTimersByTime(10000);
    await flushMicrotasks();
    expect(setSos).toHaveBeenCalledTimes(1);
    expect(setSos).toHaveBeenCalledWith(true);
    expect(ctrl.getState().phase).toBe('sent');

    detach();
  });

  it('opened breakaway clasp uses the 5-second countdown flow', async () => {
    const send = fakeCharm();
    const setSos = vi.fn(async () => true);
    const ctrl = new KavachSosController({ isActive: () => true, setSos }, () => true);
    const detach = ctrl.attachToBleBridge(bleHardwareBridge);

    await bleHardwareBridge.connectCharm();
    send(KAVACH_CHAR_DECOUPLING_UUID, 1);

    expect(ctrl.getState().phase).toBe('countdown');
    expect(ctrl.getState().triggerKind).toBe('clasp_opened');
    expect(ctrl.getState().secondsLeft).toBe(KAVACH_COUNTDOWN_SECONDS);
    expect(setSos).not.toHaveBeenCalled();

    vi.advanceTimersByTime(5000);
    await flushMicrotasks();
    expect(setSos).toHaveBeenCalledTimes(1);
    expect(ctrl.getState().phase).toBe('sent');

    detach();
  });

  it('uses "Connection to your Kavach was lost" and never "forcibly separated"', () => {
    kavachSosController.triggerConnectionLost();
    const html = renderToStaticMarkup(
      React.createElement(KavachSosOverlay, { onStartSharing: () => {} })
    );
    expect(html).toContain('Are you safe?');
    expect(html).toContain('Connection to your Kavach was lost');
    expect(html).toContain('15');
    expect(html).not.toMatch(/forcibly separated/i);

    const cockpitSrc = fs.readFileSync('src/components/Hardware/LanternHardwareCockpit.tsx', 'utf8');
    expect(cockpitSrc).not.toMatch(/forcibly separated/i);
    expect(cockpitSrc).toContain('Connection to your Kavach was lost');
  });
});
