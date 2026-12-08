import { describe, it, expect } from 'vitest';
import { buildSmsHref, sosMessage } from '../src/utils/sms';

describe('SOS text message', () => {
  it('Android: all guardians in one message, text encoded', () => {
    const href = buildSmsHref(['+91 98765 43210', '(022) 1234-5678'], 'Help & call', 'Mozilla/5.0 (Linux; Android 14)');
    expect(href).toBe('sms:+919876543210,02212345678?body=Help%20%26%20call');
  });

  it('iPhone uses its own format', () => {
    const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)';
    expect(buildSmsHref(['+919876543210'], 'Hi', ua)).toBe('sms:+919876543210&body=Hi');
    expect(buildSmsHref(['+919876543210', '+919800000001'], 'Hi', ua)).toBe('sms:/open?addresses=+919876543210,+919800000001&body=Hi');
  });

  it('drops empty or junk numbers', () => {
    expect(buildSmsHref(['', 'abc', '12'], 'x', 'Android')).toBe('sms:?body=x');
  });

  it('message has the location link, freshness, battery and 112', () => {
    const m = sosMessage({ name: 'Asha', position: [18.52, 73.85], accuracyM: 12, battery: 9, trackingUrl: 'https://x/?mode=track#a.b' });
    expect(m).toContain('SOS from Asha');
    expect(m).toContain('https://maps.google.com/?q=18.52000,73.85000');
    expect(m).toContain('±12 m');
    expect(m).toContain('Live: https://x/?mode=track#a.b');
    expect(m).toContain('Battery 9%');
    expect(m).toContain('call 112');
  });

  it('says honestly when only the last known location or none is available', () => {
    expect(sosMessage({ position: [18.5, 73.8], isLastKnown: true })).toContain('Last known location');
    expect(sosMessage({ position: null })).toContain('location is not available');
  });
});
