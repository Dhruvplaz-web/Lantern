import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import { DepartureTimePicker, nextLocalTime } from '../src/components/Sidebar/DepartureTimePicker';

describe('Travel mode bar layout & live user clock sync', () => {
  it('uses a balanced 3-column grid for travel modes (no empty 4th column)', () => {
    const css = fs.readFileSync('src/index.css', 'utf8');
    expect(css).toContain('grid-template-columns: repeat(3, minmax(0, 1fr));');
    expect(css).not.toContain('grid-template-columns: repeat(4, 1fr);');
  });

  it('nextLocalTime picks today when upcoming and tomorrow when already passed', () => {
    const base = new Date(2026, 11, 29, 22, 15, 0, 0);
    const sameDay = nextLocalTime(23, 0, base);
    expect(sameDay.getDate()).toBe(29);
    expect(sameDay.getHours()).toBe(23);
    expect(sameDay.getMinutes()).toBe(0);

    const nextDay = nextLocalTime(21, 0, base);
    expect(nextDay.getDate()).toBe(30);
    expect(nextDay.getHours()).toBe(21);
    expect(nextDay.getMinutes()).toBe(0);
  });

  it('DepartureTimePicker shows live synced time when leaving now and hides live badge for custom time', () => {
    const now = new Date(2026, 11, 29, 0, 19, 0, 0);
    const liveHtml = renderToStaticMarkup(
      React.createElement(DepartureTimePicker, {
        value: null,
        onChange: () => {},
        currentLanguage: 'en',
        now,
      })
    );
    expect(liveHtml).toContain('Now · 12:19 am');
    expect(liveHtml).toContain('Synced with your clock');
    expect(liveHtml).toContain('value="00:19"');
    expect(liveHtml).toContain('after dark');

    const custom = new Date(2026, 11, 29, 10, 30, 0, 0);
    const customHtml = renderToStaticMarkup(
      React.createElement(DepartureTimePicker, {
        value: custom,
        onChange: () => {},
        currentLanguage: 'en',
        now,
      })
    );
    expect(customHtml).not.toContain('Synced with your clock');
    expect(customHtml).toContain('value="10:30"');
    expect(customHtml).toContain('10:30 am');
    expect(customHtml).not.toContain('after dark');
  });

  it('App.tsx syncs liveNow on visibilitychange/focus and passes it to DepartureTimePicker', () => {
    const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
    expect(appSrc).toContain('visibilitychange');
    expect(appSrc).toContain('now={liveNow}');
    expect(appSrc).toContain('departureTime ?? liveNow');
  });
});
