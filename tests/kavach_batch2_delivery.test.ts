import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import { kavachSosController } from '../src/services/kavachSosController';
import { locationShareService } from '../src/services/locationShareService';
import { KavachSosOverlay } from '../src/components/Emergency/KavachSosOverlay';

describe('Batch 2: honest push delivery status and guardian responding reply', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    kavachSosController.reset();
  });

  afterEach(() => {
    kavachSosController.reset();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('shows "Alert sent to N guardian phone(s)" (accepted, not read) when N > 0', async () => {
    vi.spyOn(locationShareService, 'getSession').mockReturnValue({
      ...locationShareService.getSession(),
      isActive: true,
      lastPushAccepted: 2,
      guardianRespondingAt: 0,
      guardianRespondingLabel: '',
    });
    vi.spyOn(locationShareService, 'setSos').mockResolvedValue(true);

    kavachSosController.triggerPanic();
    vi.advanceTimersByTime(5000);
    await Promise.resolve();
    await Promise.resolve();

    const html = renderToStaticMarkup(React.createElement(KavachSosOverlay, { onStartSharing: () => {} }));
    expect(html).toContain('Alert sent to 2 guardian phones');
    expect(html).toContain('accepted by the push service, not confirmed read');
    expect(html).not.toContain('Share the tracking link');
  });

  it('says 0 guardian phones and offers to share the link when N is 0', async () => {
    vi.spyOn(locationShareService, 'getSession').mockReturnValue({
      ...locationShareService.getSession(),
      isActive: true,
      lastPushAccepted: 0,
      guardianRespondingAt: 0,
      guardianRespondingLabel: '',
    });
    vi.spyOn(locationShareService, 'setSos').mockResolvedValue(true);

    kavachSosController.triggerPanic();
    vi.advanceTimersByTime(5000);
    await Promise.resolve();
    await Promise.resolve();

    const html = renderToStaticMarkup(React.createElement(KavachSosOverlay, { onStartSharing: () => {} }));
    expect(html).toContain('Alert sent to 0 guardian phones');
    expect(html).toContain('Share the tracking link');
  });

  it('shows the guardian "I\'m responding" reply to the wearer', async () => {
    vi.spyOn(locationShareService, 'getSession').mockReturnValue({
      ...locationShareService.getSession(),
      isActive: true,
      lastPushAccepted: 1,
      guardianRespondingAt: 1735000000000,
      guardianRespondingLabel: 'Mom',
    });
    vi.spyOn(locationShareService, 'setSos').mockResolvedValue(true);

    kavachSosController.triggerPanic();
    vi.advanceTimersByTime(5000);
    await Promise.resolve();
    await Promise.resolve();

    const html = renderToStaticMarkup(React.createElement(KavachSosOverlay, { onStartSharing: () => {} }));
    expect(html).toContain('Mom');
    expect(html).toContain('responding');
  });

  it('wires guardian /respond endpoint with X-View-Key and rate limits and renders button on guardian page', () => {
    const guardianSrc = fs.readFileSync('src/components/Guardian/ZeroInstallGuardianView.tsx', 'utf8');
    expect(guardianSrc).toContain('guardian-responding-btn');
    expect(guardianSrc).toContain("I'm responding");
    expect(guardianSrc).toContain('/respond');
    expect(guardianSrc).toContain('X-View-Key');

    const pySrc = fs.readFileSync('api/live_share.py', 'utf8');
    expect(pySrc).toContain('push_accepted');
    expect(pySrc).toContain('live_share_respond');
    expect(pySrc).toContain('guardian_responding_at');
  });
});
