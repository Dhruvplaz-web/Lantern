import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';

describe('G3: Android manifest and foreground service honesty', () => {
  it('never requests silent SEND_SMS permission', () => {
    const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf-8');
    expect(manifest).not.toContain('SEND_SMS');
    expect(manifest).toContain('FOREGROUND_SERVICE_LOCATION');
  });

  it('uses explicit Android Q+ foregroundServiceType, ACTION_STOP, and honest copy in BackgroundWatchdogService', () => {
    const java = readFileSync(
      'android/app/src/main/java/in/lantern/app/BackgroundWatchdogService.java',
      'utf-8'
    );
    expect(java).toContain('FOREGROUND_SERVICE_TYPE_LOCATION');
    expect(java).toContain('ACTION_STOP');
    expect(java).toContain('START_NOT_STICKY');
    expect(java).toContain('"Stop"');
    expect(java).not.toContain('SOS Guard Active');
  });
});
