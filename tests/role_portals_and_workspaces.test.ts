import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import { VolunteerCockpit } from '../src/components/Volunteer/VolunteerCockpit';

describe('All 4 role logins & workspaces', () => {
  it('AuthModal defines all 4 roles cleanly without stale fake claims', () => {
    const src = fs.readFileSync('src/components/Auth/AuthModal.tsx', 'utf8');
    expect(src).toContain('auth-role-tab-');
    expect(src).toContain("['commuter', 'admin', 'volunteer', 'enterprise']");
    expect(src).toContain('gridTemplateColumns: `repeat(${visibleRoles.length}, minmax(0, 1fr))`');
    // Stale false claims removed
    expect(src).not.toMatch(/ML hazard breakdowns/i);
    expect(src).not.toMatch(/automated SOS alerts/i);
    expect(src).not.toMatch(/SCADA streetlamp fault ticketing/i);
    expect(src).not.toMatch(/police dispatch sync/i);
    // All 4 views clearly define their features
    expect(src).toContain('Commuter Features');
    expect(src).toContain('Civic Admin Features');
    expect(src).toContain('Sahayak Features');
    expect(src).toContain('Enterprise Features');
  });

  it('VolunteerCockpit renders real interactive controls and no fake radio/volunteer claims', () => {
    const html = renderToStaticMarkup(React.createElement(VolunteerCockpit));
    expect(html).toContain('Suraksha Sahayak Workspace');
    expect(html).toContain('Log Drill Alert');
    expect(html).toContain('Local Demo');
    expect(html).toContain('tel:112');
    expect(html).toContain('tel:181');
    expect(html).toContain('tel:1091');
    expect(html).not.toContain('Direct radio patch');
    expect(html).not.toContain('#MH-12-841');
    expect(html).not.toContain('3.8 min');
  });

  it('EnterpriseCockpit removes fake tenant, fake live GPS telemetry, and alert() stubs', () => {
    const src = fs.readFileSync('src/components/Enterprise/EnterpriseCockpit.tsx', 'utf8');
    expect(src).not.toContain('TECH_MAHINDRA_HQ');
    expect(src).not.toContain('LIVE GPS &amp; CELLULAR TELEMETRY');
    expect(src).not.toContain('Real-time geofence monitoring active');
    expect(src).not.toMatch(/\balert\(/);
    expect(src).toContain('STORAGE_ROSTER_KEY');
    expect(src).toContain('URL.revokeObjectURL');
  });
});
