/**
 * Builds an sms: link that opens the phone's own messaging app with recipients and text filled
 * in. The person still taps Send, and it goes over their mobile plan, so it works without internet
 * and costs Lantern nothing. Android and iPhone use slightly different formats.
 */
export function buildSmsHref(numbers: string[], body: string, userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : ''): string {
  const clean = numbers.map(n => n.replace(/[^0-9+]/g, '')).filter(n => n.replace(/\D/g, '').length >= 3);
  const text = encodeURIComponent(body);
  const ios = /iPhone|iPad|iPod/i.test(userAgent);
  if (ios) {
    return clean.length > 1 ? `sms:/open?addresses=${clean.join(',')}&body=${text}` : `sms:${clean[0] ?? ''}&body=${text}`;
  }
  return `sms:${clean.join(',')}?body=${text}`;
}

export function sosMessage(opts: {
  name?: string | null;
  position?: [number, number] | null;
  accuracyM?: number | null;
  positionTime?: number | null;
  isLastKnown?: boolean;
  battery?: number | null;
  trackingUrl?: string | null;
}): string {
  const lines = [`SOS from ${opts.name?.trim() || 'me'} (sent with Lantern): I need help now.`];
  if (opts.position) {
    const [lat, lon] = opts.position;
    const when = opts.positionTime ? new Date(opts.positionTime).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
    lines.push(`${opts.isLastKnown ? 'Last known location' : 'My location'}${when ? ` (${when})` : ''}${opts.accuracyM ? `, ±${Math.round(opts.accuracyM)} m` : ''}:`);
    lines.push(`https://maps.google.com/?q=${lat.toFixed(5)},${lon.toFixed(5)}`);
  } else {
    lines.push('My location is not available.');
  }
  if (opts.trackingUrl) lines.push(`Live: ${opts.trackingUrl}`);
  if (typeof opts.battery === 'number') lines.push(`Battery ${opts.battery}%.`);
  lines.push('If you cannot reach me, call 112.');
  return lines.join('\n');
}
