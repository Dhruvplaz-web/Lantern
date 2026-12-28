import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import { SachetAlertsBanner } from '../src/components/Sidebar/SachetAlertsBanner';

describe('Sprint 1 — Core functional fixes (SACHET UI, Mappls URL reload, nested button, honest shelter labels)', () => {
  it('SachetAlertsBanner module exports a React component and uses official SACHET endpoint via apiUrl', () => {
    const src = fs.readFileSync('src/components/Sidebar/SachetAlertsBanner.tsx', 'utf8');
    expect(src).toContain('/api/alerts/sachet');
    expect(src).toContain('sachet.ndma.gov.in');
    expect(src).toContain('Official alerts unavailable');
    expect(typeof renderToStaticMarkup(React.createElement(SachetAlertsBanner, { originCoords: [18.52, 73.85] }))).toBe('string');
  });

  it('App.tsx serializes mappls_/photon_ locations as coord_lat_lng with name params so URLs reload cleanly', () => {
    const app = fs.readFileSync('src/App.tsx', 'utf8');
    expect(app).toContain("loc.id.startsWith('mappls_')");
    expect(app).toContain("params.set('destName'");
    expect(app).toContain('<SachetAlertsBanner');
  });

  it('RouteComparisonCard uses <article> instead of <div role="button"> wrapping buttons', () => {
    const card = fs.readFileSync('src/components/Sidebar/RouteComparisonCard.tsx', 'utf8');
    expect(card).toContain('<article');
    expect(card).not.toMatch(/gmaps-route-card[\s\S]{0,120}role="button"/);
  });

  it('SheltersDropdown removes unverified 24/7, armed security, CCTV, and Guarded claims', () => {
    const drop = fs.readFileSync('src/components/Common/SheltersDropdown.tsx', 'utf8');
    expect(drop).not.toContain('armed security');
    expect(drop).not.toContain('continuous neon lighting & CCTV');
    expect(drop).not.toContain('Verified 24/7 Nearby Havens');
    expect(drop).not.toMatch(/>\s*24\/7\s*<\/span>/);
  });
});
