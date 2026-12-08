import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const TARGET_FILES = [
  'src/components/Simulation/SafetyCheckModal.tsx',
  'src/components/Emergency/EmergencySosModal.tsx',
  'src/components/Emergency/FakeCallModal.tsx',
  'src/components/Sidebar/QuickSafeHavenButton.tsx',
  'src/components/Sidebar/NearestPoliceCard.tsx',
];

const FORBIDDEN_STRINGS = [
  'Safety Verified',
  '+91 96651 84535',
  '+91 98220 12345',
  'WhatsApp Alert sent',
  'LIVE SYNC',
];

describe('Batch 1E-1 — Remove deceptive duress flow and false alert claims', () => {
  for (const relPath of TARGET_FILES) {
    it(`${relPath} contains none of the forbidden deceptive strings or PIN 9999`, () => {
      const content = fs.readFileSync(path.resolve(relPath), 'utf8');
      for (const bad of FORBIDDEN_STRINGS) {
        expect(content).not.toContain(bad);
      }
      // Check for PIN 9999 (excluding CSS zIndex: 9999 and '9999px')
      const strippedCss = content
        .replace(/zIndex:\s*9999/g, '')
        .replace(/9999px/g, '');
      expect(strippedCss).not.toContain('9999');
    });
  }

  it('disables DURESS_DISMISSAL_ENABLED in SafetyCheckModal and EmergencySosModal', () => {
    const safetyCheck = fs.readFileSync(
      path.resolve('src/components/Simulation/SafetyCheckModal.tsx'),
      'utf8'
    );
    const sosModal = fs.readFileSync(
      path.resolve('src/components/Emergency/EmergencySosModal.tsx'),
      'utf8'
    );
    expect(safetyCheck).toContain('DURESS_DISMISSAL_ENABLED = false');
    expect(sosModal).toContain('DURESS_DISMISSAL_ENABLED = false');
  });
});
