import { describe, it, expect, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join, resolve } from 'path';
import { getSiteConfig } from '../src/config/site';
import { ContactUsModal } from '../src/components/Pages/ContactUsModal';

const ROOT = resolve(__dirname, '..');
const walk = (d: string): string[] => readdirSync(d).flatMap(f => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));

describe('Batch 7A: no unowned domain, honest contact', () => {
  const env = (globalThis as any).process.env;
  afterEach(() => { delete env.VITE_CONTACT_EMAIL; delete env.VITE_SITE_URL; delete env.VITE_PRIVACY_EMAIL; });

  it('no source or index.html references the old surakshitpath.org domain', () => {
    const files = [...walk(join(ROOT, 'src')), join(ROOT, 'index.html')].filter(p => /\.(ts|tsx|html)$/.test(p));
    expect(files.filter(p => /surakshitpath\.org/i.test(readFileSync(p, 'utf-8')))).toEqual([]);
  });

  it('site config only accepts https URLs and valid emails', () => {
    env.VITE_SITE_URL = 'http://insecure.example';
    env.VITE_CONTACT_EMAIL = 'not-an-email';
    expect(getSiteConfig()).toMatchObject({ siteUrl: null, contactEmail: null, privacyEmail: null });
    env.VITE_SITE_URL = 'https://lantern.example/';
    env.VITE_CONTACT_EMAIL = 'hello@lantern.example';
    expect(getSiteConfig()).toMatchObject({ siteUrl: 'https://lantern.example', contactEmail: 'hello@lantern.example', privacyEmail: 'hello@lantern.example' });
  });

  it('contact page never claims a message was logged; without email it points to public GitHub issues', () => {
    const html = renderToStaticMarkup(React.createElement(ContactUsModal, { isOpen: true, onClose: () => {} }));
    expect(html).not.toMatch(/logged with reference|Dispatched Successfully|TKT-/);
    expect(html).toContain('contact-no-email');
    expect(html).toContain('github.com/Dhruvplaz-web/Lantern/issues');
    env.VITE_CONTACT_EMAIL = 'hello@lantern.example';
    const withEmail = renderToStaticMarkup(React.createElement(ContactUsModal, { isOpen: true, onClose: () => {} }));
    expect(withEmail).toContain('Open in my email app');
  });

  it('trip feedback starts with no rating or tags and posts to the server', () => {
    const src = readFileSync(join(ROOT, 'src/components/Commuter/TripFeedbackModal.tsx'), 'utf-8');
    expect(src).toContain('useState(0)');
    expect(src).toContain("useState<string[]>([])");
    expect(src).toContain("apiUrl('/api/feedback')");
  });
});
