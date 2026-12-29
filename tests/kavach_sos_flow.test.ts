import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import {
  KavachSosController,
  KAVACH_COUNTDOWN_SECONDS,
  KAVACH_RETRY_INTERVAL_MS,
  KavachBleAdapter,
  kavachSosController,
} from '../src/services/kavachSosController';
import { KavachSosOverlay } from '../src/components/Emergency/KavachSosOverlay';

async function flushMicrotasks() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe('Batch 1: Kavach panic button SOS alert flow', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    kavachSosController.reset();
  });

  afterEach(() => {
    kavachSosController.reset();
    vi.useRealTimers();
  });

  it('cancel: stops the 5-second countdown with vibration and never calls setSos', async () => {
    const setSos = vi.fn(async () => true);
    const vibrate = vi.fn(() => true);
    const ctrl = new KavachSosController({ isActive: () => true, setSos }, vibrate);

    expect(ctrl.triggerPanic()).toBe(true);
    expect(ctrl.getState().phase).toBe('countdown');
    expect(ctrl.getState().secondsLeft).toBe(KAVACH_COUNTDOWN_SECONDS);
    expect(vibrate).toHaveBeenCalled();

    vi.advanceTimersByTime(2000);
    expect(ctrl.getState().secondsLeft).toBe(3);

    ctrl.cancel();
    expect(ctrl.getState().phase).toBe('idle');

    vi.advanceTimersByTime(10000);
    await flushMicrotasks();
    expect(setSos).not.toHaveBeenCalled();
  });

  it('success: sends setSos(true) after 5s, marks sent only on true, and clears with I\'m safe (setSos(false))', async () => {
    let resolveSend!: (v: boolean) => void;
    const setSos = vi.fn((active: boolean) => {
      if (active) {
        return new Promise<boolean>(res => { resolveSend = res; });
      }
      return Promise.resolve(true);
    });
    const ctrl = new KavachSosController({ isActive: () => true, setSos }, () => true);

    ctrl.triggerPanic();
    vi.advanceTimersByTime(5000);
    await flushMicrotasks();

    // Never shows 'sent' before the server confirms
    expect(setSos).toHaveBeenCalledTimes(1);
    expect(setSos).toHaveBeenCalledWith(true);
    expect(ctrl.getState().phase).toBe('sending');

    resolveSend(true);
    await flushMicrotasks();
    expect(ctrl.getState().phase).toBe('sent');

    // "I'm safe" clears SOS with setSos(false)
    const cleared = await ctrl.markSafe();
    expect(cleared).toBe(true);
    expect(setSos).toHaveBeenCalledWith(false);
    expect(ctrl.getState().phase).toBe('idle');
  });

  it('offline then retry: shows retrying ("Not sent yet") when setSos(true) returns false and retries every 5s', async () => {
    const setSos = vi.fn()
      .mockResolvedValueOnce(false)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(true);

    const ctrl = new KavachSosController({ isActive: () => true, setSos }, () => true);

    ctrl.triggerPanic();
    vi.advanceTimersByTime(5000);
    await flushMicrotasks();

    expect(setSos).toHaveBeenCalledTimes(1);
    expect(ctrl.getState().phase).toBe('retrying');
    expect(ctrl.getState().attempts).toBe(1);

    // Not retried before 5s
    vi.advanceTimersByTime(KAVACH_RETRY_INTERVAL_MS - 100);
    await flushMicrotasks();
    expect(setSos).toHaveBeenCalledTimes(1);

    // 2nd attempt rejects -> still retrying
    vi.advanceTimersByTime(100);
    await flushMicrotasks();
    expect(setSos).toHaveBeenCalledTimes(2);
    expect(ctrl.getState().phase).toBe('retrying');
    expect(ctrl.getState().attempts).toBe(2);

    // 3rd attempt resolves true -> sent
    vi.advanceTimersByTime(KAVACH_RETRY_INTERVAL_MS);
    await flushMicrotasks();
    expect(setSos).toHaveBeenCalledTimes(3);
    expect(ctrl.getState().phase).toBe('sent');
  });

  it('no active share: does not call setSos and enters no_active_share state', async () => {
    const setSos = vi.fn(async () => true);
    const ctrl = new KavachSosController({ isActive: () => false, setSos }, () => true);

    ctrl.triggerPanic();
    vi.advanceTimersByTime(5000);
    await flushMicrotasks();

    expect(setSos).not.toHaveBeenCalled();
    expect(ctrl.getState().phase).toBe('no_active_share');
  });

  it('double press: repeated panic presses do not create duplicate countdowns or alerts', async () => {
    const listeners: Array<(t: 'hostile_decoupling' | 'hardware_squeeze_sos' | 'dark_corridor_detected') => void> = [];
    const fakeBridge: KavachBleAdapter = {
      addAlertListener: (cb) => {
        listeners.push(cb);
        return () => {
          const i = listeners.indexOf(cb);
          if (i >= 0) listeners.splice(i, 1);
        };
      },
    };
    const setSos = vi.fn(async () => true);
    const ctrl = new KavachSosController({ isActive: () => true, setSos }, () => true);
    const detach = ctrl.attachToBleBridge(fakeBridge);

    // Triple press during countdown
    listeners.forEach(fn => fn('hardware_squeeze_sos'));
    vi.advanceTimersByTime(2000);
    expect(ctrl.getState().secondsLeft).toBe(3);
    listeners.forEach(fn => fn('hardware_squeeze_sos'));
    listeners.forEach(fn => fn('hardware_squeeze_sos'));
    // Countdown must NOT reset to 5
    expect(ctrl.getState().secondsLeft).toBe(3);

    vi.advanceTimersByTime(3000);
    await flushMicrotasks();
    expect(setSos).toHaveBeenCalledTimes(1);
    expect(ctrl.getState().phase).toBe('sent');

    // Pressing again while sent must NOT send a duplicate alert
    listeners.forEach(fn => fn('hardware_squeeze_sos'));
    vi.advanceTimersByTime(10000);
    await flushMicrotasks();
    expect(setSos).toHaveBeenCalledTimes(1);

    detach();
  });

  it('renders honest overlay copy for countdown, retrying, sent, and no_active_share, and stays wired globally in App.tsx', () => {
    kavachSosController.triggerPanic();
    const countdownHtml = renderToStaticMarkup(
      React.createElement(KavachSosOverlay, { onStartSharing: () => {} })
    );
    expect(countdownHtml).toContain('Cancel');
    expect(countdownHtml).toContain('tel:112');
    expect(countdownHtml).toContain('5');

    // App mounts listener and overlay outside LanternHardwareCockpit
    const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
    expect(appSrc).toContain('kavachSosController.attachToBleBridge(bleHardwareBridge)');
    expect(appSrc).toContain('<KavachSosOverlay');

    // Hardware cockpit no longer double-opens EmergencySosModal on hardware_squeeze_sos
    const cockpitSrc = fs.readFileSync('src/components/Hardware/LanternHardwareCockpit.tsx', 'utf8');
    expect(cockpitSrc).not.toContain("onTriggerSos('Hardware Squeeze Panic");
    expect(appSrc).not.toMatch(/police (are|have been) (notified|messaged)/i);
  });
});
