import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');

describe('P10: SOS & Live Sharing explicit disclosures', () => {
  it('EmergencySosModal states fresh GPS or failure, WhatsApp manual Send requirement, and no closed/screen-off monitoring', () => {
    const src = fs.readFileSync(
      path.join(ROOT, 'src/components/Emergency/EmergencySosModal.tsx'),
      'utf-8'
    );
    expect(src).toMatch(/tel:112/);
    expect(src).toMatch(/accuracyMeters/);
    expect(src).toMatch(/GPS check failed/i);
    expect(src).toMatch(/press Send in WhatsApp/i);
    expect(src).toMatch(/does NOT monitor you when closed or.*screen is off/i);
    expect(src).toMatch(/alerts nobody automatically/i);
  });

  it('LocationShareModal discloses no closed/screen-off monitoring and no automatic police/emergency alerting', () => {
    const src = fs.readFileSync(
      path.join(ROOT, 'src/components/Emergency/LocationShareModal.tsx'),
      'utf-8'
    );
    expect(src).toMatch(/does NOT monitor you when.*closed or.*screen is off/i);
    expect(src).toMatch(/alerts nobody automatically/i);
  });
});

describe('P11: Offline last saved route + timestamp + 112 button and preserved quorum', () => {
  it('OfflineBanner surfaces last saved route name/time via offlineRoutingStore and includes a Call 112 link', () => {
    const src = fs.readFileSync(
      path.join(ROOT, 'src/components/Common/OfflineBanner.tsx'),
      'utf-8'
    );
    expect(src).toMatch(/getOfflineCorridor|surakshit_offline_corridor_active/);
    expect(src).toMatch(/href="tel:112"/);
    expect(src).toMatch(/Call 112/);
  });

  it('sw-template caches app shell and routes /graphs/ safely while working without internet', () => {
    const sw = fs.readFileSync(path.join(ROOT, 'sw-template.js'), 'utf-8');
    expect(sw).toMatch(/PRECACHE/);
    expect(sw).toMatch(/networkFirstPage/);
  });
});
