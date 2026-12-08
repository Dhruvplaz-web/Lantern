import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { Capacitor } from '@capacitor/core';
import { getApiBase, apiUrl } from '../src/config/apiBase';

function walkSrc(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkSrc(full));
    } else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe('Batch 2A — Single API base resolver & no localhost defaults', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('returns VITE_API_BASE_URL with trailing slashes stripped', () => {
    vi.stubEnv('VITE_API_BASE_URL', 'https://surakshitpath.vercel.app///');
    expect(getApiBase()).toBe('https://surakshitpath.vercel.app');
    expect(apiUrl('/api/mappls/status')).toBe('https://surakshitpath.vercel.app/api/mappls/status');
  });

  it('returns empty string in DEV mode (vite.config.ts proxies /api)', () => {
    vi.stubEnv('VITE_API_BASE_URL', '');
    vi.stubEnv('DEV', true as any);
    expect(getApiBase()).toBe('');
    expect(apiUrl('/api/safe-havens')).toBe('/api/safe-havens');
  });

  it('returns null on native Capacitor build when VITE_API_BASE_URL is unset', () => {
    vi.stubEnv('VITE_API_BASE_URL', '');
    vi.stubEnv('DEV', '' as any);
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);

    expect(getApiBase()).toBeNull();
    expect(apiUrl('/api/mappls/route')).toBeNull();
  });

  it('returns empty string for same-origin production web when VITE_API_BASE_URL is unset', () => {
    vi.stubEnv('VITE_API_BASE_URL', '');
    vi.stubEnv('DEV', '' as any);
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(false);

    expect(getApiBase()).toBe('');
    expect(apiUrl('/api/safety/analyze-hazard-risk')).toBe('/api/safety/analyze-hazard-risk');
  });

  it('contains no 127.0.0.1 or localhost:8000 under src/ except apiBase.ts and unimported apiClient.ts', () => {
    const srcRoot = path.resolve('src');
    const allowed = new Set([
      path.normalize('src/config/apiBase.ts'),
      path.normalize('src/services/apiClient.ts'),
    ]);

    const offenders: string[] = [];
    for (const file of walkSrc(srcRoot)) {
      const rel = path.normalize(path.relative(process.cwd(), file));
      if (allowed.has(rel)) continue;
      const content = fs.readFileSync(file, 'utf8');
      if (content.includes('127.0.0.1') || content.includes('localhost:8000')) {
        offenders.push(rel);
      }
    }

    expect(offenders).toEqual([]);
  });
});
