import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { OpeningPage } from '../src/components/Pages/OpeningPage';
import {
  OPENING_SEEN_STORAGE_KEY,
  isSharedRouteLink,
  shouldShowOpeningPage,
  markOpeningPageSeen
} from '../src/components/Pages/openingPageState';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
    removeItem: (k: string) => { store.delete(k); },
    clear: () => { store.clear(); }
  };
}

describe('OpeningPage — first-visit welcome, SVG illustration, honesty & lazy loading', () => {
  const prevWindow = (globalThis as any).window;

  beforeEach(() => {
    (globalThis as any).window = { localStorage: createMemoryStorage() };
  });

  afterEach(() => {
    if (prevWindow === undefined) delete (globalThis as any).window;
    else (globalThis as any).window = prevWindow;
  });

  it('shows on first visit only and skips for returning users or shared route links', () => {
    expect(shouldShowOpeningPage('', '/')).toBe(true);

    // Shared route / invite / guardian / mode / role links bypass opening page
    expect(isSharedRouteLink('?from=18.55,73.78&to=18.52,73.85', '/')).toBe(true);
    expect(shouldShowOpeningPage('?from=baner&to=kothrud', '/')).toBe(false);
    expect(shouldShowOpeningPage('?share=abc123', '/')).toBe(false);
    expect(shouldShowOpeningPage('?invite=tok', '/')).toBe(false);
    expect(shouldShowOpeningPage('?trip=tr_1', '/')).toBe(false);
    expect(shouldShowOpeningPage('?role=enterprise', '/')).toBe(false);
    expect(shouldShowOpeningPage('', '/jugnu')).toBe(false);

    // Returning user after clicking "Plan my route"
    markOpeningPageSeen();
    expect((globalThis as any).window.localStorage.getItem(OPENING_SEEN_STORAGE_KEY)).toBe('1');
    expect(shouldShowOpeningPage('', '/')).toBe(false);
  });

  it('renders required headline, subline, CTAs, SVG Illustration label, and three honest cards', () => {
    const html = renderToStaticMarkup(
      React.createElement(OpeningPage, {
        onStartPlanning: () => {},
        onOpenSos: () => {}
      })
    );
    expect(html).toContain('Surakshit Path');
    expect(html).toContain('Know your route before you walk it');
    expect(html).toContain('Compare routes by lighting, activity and nearby help. You make the final choice.');
    expect(html).toContain('Plan my route');
    expect(html).toContain('Illustration');
    expect(html).toContain('Faster · darker');
    expect(html).toContain('Lit route');
    expect(html).toContain('<svg');
    expect(html).toContain('Compare routes');
    expect(html).toContain('Find nearby help');
    expect(html).toContain('SOS');

    // Honesty checks: no guarantees, user counts, testimonials, or "verified" claims
    expect(html).not.toMatch(/guarantee|100%\s*safe|verified|testimonial|active users|trusted by \d+/i);
  });

  it('is lazy-loaded from App.tsx, uses no external images, reopens via logo, and respects reduced motion', () => {
    const repo = process.cwd();
    const appSrc = fs.readFileSync(path.join(repo, 'src/App.tsx'), 'utf8');
    expect(appSrc).toMatch(/React\.lazy\(\(\) => import\('\.\/components\/Pages\/OpeningPage'\)\)/);
    expect(appSrc).toContain('onLogoClick={() => setIsOpeningOpen(true)}');

    const pageSrc = fs.readFileSync(path.join(repo, 'src/components/Pages/OpeningPage.tsx'), 'utf8');
    expect(pageSrc).not.toMatch(/https?:\/\/.*\.(png|jpg|jpeg|webp|svg|gif)/i);

    const css = fs.readFileSync(path.join(repo, 'src/index.css'), 'utf8');
    expect(css).toContain('prefers-reduced-motion: reduce');
    expect(css).toContain('.opening-lit-route-line');
  });
});
