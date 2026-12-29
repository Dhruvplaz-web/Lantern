import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import { CivicAdminDashboard } from '../src/components/Admin/CivicAdminDashboard';
import { DEMO_CIVIC_ADMIN_USER } from '../src/services/firebaseAuthService';
import { SAMPLE_DEMO_NOTICE } from '../src/components/Admin/civicAdminDemoData';

describe('Civic Admin DEMO dashboard and demo login', () => {
  it('uses Demo Officer / DEMO-001 / demo@example.com with no .gov.in or Official claims', () => {
    expect(DEMO_CIVIC_ADMIN_USER.displayName).toBe('Demo Officer');
    expect(DEMO_CIVIC_ADMIN_USER.officerId).toBe('DEMO-001');
    expect(DEMO_CIVIC_ADMIN_USER.email).toBe('demo@example.com');
    expect(DEMO_CIVIC_ADMIN_USER.email).not.toMatch(/\.gov\.in/i);
    expect(DEMO_CIVIC_ADMIN_USER.department).not.toMatch(/official/i);

    const authModal = fs.readFileSync('src/components/Auth/AuthModal.tsx', 'utf8');
    expect(authModal).toContain('Log in with Demo ID');
    expect(authModal).not.toMatch(/officer@municipal\.gov\.in/i);
    expect(authModal).not.toMatch(/>\s*RP\s*</);
  });

  it('renders permanent DEMO – sample data banner, honest labels, 5 KPI cards, 4 tabs, exports, and dark-spot list', () => {
    const html = renderToStaticMarkup(
      React.createElement(CivicAdminDashboard, {
        onHighlightEdge: () => {},
        onExitDemo: () => {},
      })
    );

    expect(html).toContain('DEMO – sample data');
    expect(html).toContain('SCADA: not connected');
    expect(html).not.toContain('SCADA ACTIVE');
    expect(html).toContain('Sample reports');
    expect(html).not.toContain('Live Citizen Hazard Reports');
    expect(html).toContain('Demo Officer');
    expect(html).toContain('DEMO-001');
    expect(html).toContain('demo@example.com');
    expect(html).not.toMatch(/\.gov\.in/i);
    expect(html).not.toMatch(/\bOfficial\b/i);

    // 5 KPI cards
    expect(html).toContain('DARK SPOTS');
    expect(html).toContain('SMART POLES');
    expect(html).toContain('ROAD WORKS');
    expect(html).toContain('CRIME ZONES');
    expect(html).toContain('SAMPLE REPORTS');

    // 4 tabs + export buttons + dark spots
    expect(html).toContain('Streetlights');
    expect(html).toContain('Road Works');
    expect(html).toContain('Crime Zones');
    expect(html).toContain('Citizen Triage');
    expect(html).toContain('GeoJSON');
    expect(html).toContain('CSV');
    expect(html).toContain('JSON');
    expect(html).toContain('EXPORT SAMPLE DATA:');
    expect(html).toContain('Tathawade Interior Agricultural Lane');
  });

  it('never calls /api/civic, accountApi, or fetch, and marks exported files as sample data', () => {
    const src = fs.readFileSync('src/components/Admin/CivicAdminDashboard.tsx', 'utf8');
    const dataSrc = fs.readFileSync('src/components/Admin/civicAdminDemoData.ts', 'utf8');
    const codeOnly = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

    expect(codeOnly).not.toMatch(/\bfetch\s*\(/);
    expect(codeOnly).not.toMatch(/accountApi\./);
    expect(dataSrc).not.toMatch(/images\.unsplash\.com/i);
    expect(src).toContain('surakshit-civic-DEMO-sample-');
    expect(src).toContain('sampleData: true');
    expect(src).toContain('SAMPLE_DEMO');
    expect(SAMPLE_DEMO_NOTICE).toContain('DEMO – sample data');

    // Main's real CivicAdminConsole stays lazy-loaded for signed-in Firebase users
    const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
    expect(appSrc).toMatch(/React\.lazy\(\(\) => import\('\.\/components\/Admin\/CivicAdminConsole'\)/);
    expect(appSrc).toContain('CivicAdminDashboard');
    expect(appSrc).toContain('Log in with Demo ID');
  });
});
