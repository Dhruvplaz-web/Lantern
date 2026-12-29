import { describe, expect, it, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildQrSvgPath } from '../src/components/Emergency/ShareQrCode';
import { isUsableAccuracyMeters } from '../src/components/Guardian/ZeroInstallGuardianView';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Phase 2: local-only Guardian QR code & bounded GPS accuracy halo', () => {
  it('encodes private #shareId.viewKey URLs into SVG path with zero network requests', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const url = 'https://lantern.example/?mode=track#abc123def456.SecretViewKey_987654';
    const result = buildQrSvgPath(url);
    expect(result).not.toBeNull();
    expect(result!.size).toBeGreaterThanOrEqual(21);
    expect(result!.path.startsWith('M')).toBe(true);
    expect(result!.path).toContain('h1v1h-1z');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('rejects empty or oversized payloads instead of throwing', () => {
    expect(buildQrSvgPath('')).toBeNull();
    expect(buildQrSvgPath('   ')).toBeNull();
    expect(buildQrSvgPath('x'.repeat(2049))).toBeNull();
  });

  it('validates GPS accuracy bounds before drawing guardian halo', () => {
    expect(isUsableAccuracyMeters(12)).toBe(true);
    expect(isUsableAccuracyMeters(4999)).toBe(true);
    expect(isUsableAccuracyMeters(0)).toBe(false);
    expect(isUsableAccuracyMeters(-10)).toBe(false);
    expect(isUsableAccuracyMeters(5000)).toBe(false);
    expect(isUsableAccuracyMeters(Number.NaN)).toBe(false);
    expect(isUsableAccuracyMeters(Number.POSITIVE_INFINITY)).toBe(false);
    expect(isUsableAccuracyMeters(null)).toBe(false);
    expect(isUsableAccuracyMeters(undefined)).toBe(false);
  });

  it('never uses external QR image APIs or dangerouslySetInnerHTML', () => {
    const qrSrc = readFileSync(resolve('src/components/Emergency/ShareQrCode.tsx'), 'utf8');
    expect(qrSrc).not.toMatch(/qrserver|chart\.googleapis|quickchart|dangerouslySetInnerHTML/i);

    const modalSrc = readFileSync(resolve('src/components/Emergency/LocationShareModal.tsx'), 'utf8');
    expect(modalSrc).toContain('FEATURES.guardianQr');
    expect(modalSrc).toContain('ErrorBoundary');
    expect(modalSrc).toContain("import('./ShareQrCode')");
  });
});
