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

import { safetyText, Lang } from '../i18n/safetyText';
import { encodeDigipin } from './digipin';

export function sosMessage(opts: {
  name?: string | null;
  position?: [number, number] | null;
  accuracyM?: number | null;
  positionTime?: number | null;
  isLastKnown?: boolean;
  battery?: number | null;
  trackingUrl?: string | null;
  routeName?: string | null;
  note?: string | null;
  lang?: Lang;
}): string {
  const t = safetyText(opts.lang).sms;
  const lines = [opts.name?.trim() ? t.from(opts.name.trim()) : t.fromAnon];
  if (opts.position) {
    const [lat, lon] = opts.position;
    const when = opts.positionTime ? new Date(opts.positionTime).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
    lines.push(`${opts.isLastKnown ? t.lastKnown : t.myLocation}${when ? ` (${when})` : ''}${opts.accuracyM ? `, ±${Math.round(opts.accuracyM)} m` : ''}:`);
    lines.push(`https://maps.google.com/?q=${lat.toFixed(5)},${lon.toFixed(5)}`);
    const digipin = encodeDigipin(lat, lon);
    if (digipin) lines.push(`DIGIPIN: ${digipin}`);
  } else {
    lines.push(t.noLocation);
  }
  if (opts.routeName?.trim()) lines.push(`Route: ${opts.routeName.trim()}`);
  if (opts.note?.trim()) lines.push(`Details: ${opts.note.trim()}`);
  if (opts.trackingUrl) lines.push(`${t.live}: ${opts.trackingUrl}`);
  if (typeof opts.battery === 'number') lines.push(t.battery(opts.battery));
  lines.push(t.call112);
  return lines.join('\n');
}

/**
 * Concise, structured draft tailored for ERSS 112 or a mapped police station.
 * Always sent manually by the user — never claims automatic police dispatch.
 */
export function policeMessage(opts: {
  name?: string | null;
  stationName?: string | null;
  position?: [number, number] | null;
  accuracyM?: number | null;
  positionTime?: number | null;
  isLastKnown?: boolean;
  battery?: number | null;
  trackingUrl?: string | null;
  routeName?: string | null;
  note?: string | null;
}): string {
  const header = opts.stationName?.trim()
    ? `EMERGENCY HELP REQUEST (To: ${opts.stationName.trim()})`
    : 'EMERGENCY HELP REQUEST (ERSS 112)';
  const lines = [header];
  if (opts.name?.trim()) lines.push(`From: ${opts.name.trim()}`);
  if (opts.position) {
    const [lat, lon] = opts.position;
    const when = opts.positionTime
      ? new Date(opts.positionTime).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
      : '';
    lines.push(
      `${opts.isLastKnown ? 'Last known location' : 'Current location'}${when ? ` (${when})` : ''}${opts.accuracyM ? ` ±${Math.round(opts.accuracyM)}m` : ''}: ${lat.toFixed(5)}, ${lon.toFixed(5)}`
    );
    lines.push(`Map: https://maps.google.com/?q=${lat.toFixed(5)},${lon.toFixed(5)}`);
    const digipin = encodeDigipin(lat, lon);
    if (digipin) lines.push(`DIGIPIN: ${digipin}`);
  } else {
    lines.push('Location: unavailable (GPS pending)');
  }
  if (opts.routeName?.trim()) lines.push(`Route: ${opts.routeName.trim()}`);
  if (opts.note?.trim()) lines.push(`Note: ${opts.note.trim()}`);
  if (opts.trackingUrl) lines.push(`Live link: ${opts.trackingUrl}`);
  if (typeof opts.battery === 'number') lines.push(`Battery: ${Math.round(opts.battery)}%`);
  lines.push('Please send assistance or call me back immediately.');
  return lines.join('\n');
}
