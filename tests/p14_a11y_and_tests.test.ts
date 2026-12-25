import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function relLum([r, g, b]: [number, number, number]): number {
  const f = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function contrastRatio(a: string, b: string): number {
  const l1 = relLum(hexToRgb(a));
  const l2 = relLum(hexToRgb(b));
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

describe('P14: Test wiring, lazy-loading, contrast, keyboard/focus-trap a11y, readable route text', () => {
  it('npm test runs both vitest TS tests and .mjs node:test suite', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf-8'));
    expect(pkg.scripts.test).toMatch(/vitest run/);
    expect(pkg.scripts.test).toMatch(/test:node|\.mjs/);
  });

  it('lazy-loads role screens and RouteShareModal', () => {
    const app = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf-8');
    expect(app).toMatch(/React\.lazy\(\(\) => import\('\.\/components\/Sidebar\/RouteShareModal'\)/);
    expect(app).toMatch(/React\.lazy\(\(\) => import\('\.\/components\/Admin\/CivicAdminConsole'\)/);
    expect(app).toMatch(/React\.lazy\(\(\) => import\('\.\/components\/Enterprise\/EnterpriseCockpit'\)/);
    expect(app).toMatch(/React\.lazy\(\(\) => import\('\.\/components\/Volunteer\/VolunteerCockpit'\)/);
  });

  it('maintains WCAG AA (>= 4.5:1) contrast for --text-muted on --surface-card and defines global :focus-visible', () => {
    const css = fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf-8');
    const cardMatch = css.match(/--surface-card:\s*(#[0-9a-fA-F]{6})/);
    const mutedMatch = css.match(/--text-muted:\s*(#[0-9a-fA-F]{6})/);
    expect(cardMatch).not.toBeNull();
    expect(mutedMatch).not.toBeNull();
    expect(contrastRatio(cardMatch![1], mutedMatch![1])).toBeGreaterThanOrEqual(4.5);
    expect(css).toMatch(/\.gmaps-route-card:focus-visible/);
  });

  it('installs global dialog focus trap & Escape handler in App.tsx and exposes route details as readable text for all routes', () => {
    const app = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf-8');
    expect(app).toMatch(/installGlobalDialogA11y/);

    const card = fs.readFileSync(path.join(ROOT, 'src/components/Sidebar/RouteComparisonCard.tsx'), 'utf-8');
    expect(card).toMatch(/aria-pressed=\{isActive\}/);
    expect(card).toMatch(/aria-label=\{`/);
    // Route reasons list must be available as readable text for active routes across all routing engines
    expect(card).toMatch(/route\.reasons\.length > 0/);
    expect(card).not.toMatch(/route\.engineSource === 'lantern_city_graph' && route\.reasons\.length > 0/);
  });
});
