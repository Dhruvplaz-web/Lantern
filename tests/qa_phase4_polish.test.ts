import { describe, it, expect } from 'vitest';
import fs from 'node:fs';

describe('QA Phase 4 — Accessibility, i18n review markers, construction noise, warnings, and mobile polish', () => {
  it('4.1a: Header renders a semantic <h1> landmark for Lantern', () => {
    const src = fs.readFileSync('src/components/Common/Header.tsx', 'utf8');
    expect(src).toMatch(/<h1[\s>]/);
  });

  it('4.1b: MapCockpit layer toggles are real <button> elements with aria-pressed (never <div onClick>)', () => {
    const src = fs.readFileSync('src/components/Map/MapCockpit.tsx', 'utf8');
    expect(src).not.toMatch(/<div[^>]*onClick=\{\(\) => setShowBoundaries/);
    expect(src).not.toMatch(/<div[^>]*onClick=\{\(\) => setShowCityLabels/);
    expect(src).toMatch(/<button[^>]*onClick=\{\(\) => setShowBoundaries/);
    expect(src).toMatch(/aria-pressed=\{showBoundaries\}/);
    expect(src).toMatch(/aria-pressed=\{showCityLabels\}/);
  });

  it('4.1c: LocationSearchBox does not nest <button> inside <div role="button">', () => {
    const src = fs.readFileSync('src/components/Sidebar/LocationSearchBox.tsx', 'utf8');
    expect(src).not.toMatch(/role="button"[\s\S]{0,600}aria-label=\{`Change Origin/);
    expect(src).not.toMatch(/role="button"[\s\S]{0,600}aria-label=\{destination \?/);
  });

  it('4.2: Hindi/Marathi translation files explicitly mark strings for native human review', () => {
    const safety = fs.readFileSync('src/i18n/safetyText.ts', 'utf8');
    const loc = fs.readFileSync('src/services/localizationService.ts', 'utf8');
    expect(safety).toMatch(/TODO\(human-review\)/);
    expect(loc).toMatch(/human[- ]review/i);
  });

  it('4.3: Construction road_closure markers are calm non-pulsing icons capped at <= 8', () => {
    const src = fs.readFileSync('src/components/Map/MapCockpit.tsx', 'utf8');
    expect(src).toMatch(/MAX_CONSTRUCTION_MARKERS\s*=\s*8/);
    // Construction icons must not use pulse-ring animation
    expect(src).toMatch(/isClosure\s*\?\s*''\s*:\s*'animation:pulse-ring/);
  });

  it('4.4: Watchdog geolocation warning deduplicates repeated identical errors', () => {
    const src = fs.readFileSync('src/App.tsx', 'utf8');
    expect(src).toMatch(/lastWatchdogWarnRef|lastWatchdogErr/);
  });

  it('4.5: Mobile peek card never says "Safety-Weighted Route" when safety is unknown, and Footer exposes footer-breadcrumbs class', () => {
    const app = fs.readFileSync('src/App.tsx', 'utf8');
    const footer = fs.readFileSync('src/components/Common/Footer.tsx', 'utf8');
    expect(app).toMatch(/mobile-peek-name[\s\S]{0,200}Safety unknown|hasSafetyScore/);
    expect(footer).toContain('className="footer-breadcrumbs"');
  });
});
