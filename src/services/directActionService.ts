/**
 * SurakshitPath - Universal Direct Call & Instant Messaging Dispatcher
 * 
 * Guarantees zero-lag direct phone dialing across mobile browsers, Capacitor Android WebViews,
 * and desktop environments with automatic clipboard failover.
 * Eliminates intermediate web redirect screens on WhatsApp mobile dispatch.
 */

/**
 * Sanitizes and extracts the primary dialable phone number from arbitrary directory text
 * e.g. "020-22934200 / 112" -> "02022934200"
 * e.g. "+91 98765 43210" -> "+919876543210"
 * e.g. "112" -> "112"
 */
export function sanitizePhoneNumber(raw: string): string {
  if (!raw) return '112';

  // Take the first segment before any slash, semicolon, or 'or'
  const firstPart = raw.split(/[\/;|]|\bor\b/i)[0].trim();

  // If short emergency helpline (e.g. 112, 1091, 100, 108)
  const digitsOnly = firstPart.replace(/\D/g, '');
  if (digitsOnly.length <= 4) {
    return digitsOnly || '112';
  }

  // If standard Indian number with +91 or 10-digit mobile
  if (digitsOnly.length === 10) {
    return `+91${digitsOnly}`;
  }

  if (digitsOnly.length === 12 && digitsOnly.startsWith('91')) {
    return `+${digitsOnly}`;
  }

  // Retain landline with leading zero or sanitized digits
  return firstPart.replace(/[^\d+]/g, '') || digitsOnly || '112';
}

const GENERIC_HELPLINE_NUMBERS = new Set(['112', '100', '101', '102', '108', '181', '1091', '1098']);

/**
 * Extracts a real facility-specific phone number when present.
 * Returns null when the record has no direct phone number (or only generic national helplines like 112/108/181),
 * so UI components can honestly label 112 as the National Emergency Line rather than the station's number.
 */
export function extractDirectPhoneNumber(raw?: string | null): string | null {
  if (!raw || !raw.trim()) return null;
  const parts = raw.split(/[\/;|]|\bor\b/i).map((p) => p.trim()).filter(Boolean);
  for (const part of parts) {
    const digits = part.replace(/\D/g, '');
    if (digits.length < 6 || GENERIC_HELPLINE_NUMBERS.has(digits)) {
      continue;
    }
    return sanitizePhoneNumber(part);
  }
  return null;
}

/**
 * Triggers an immediate direct phone call
 * 1. Executes native tel: protocol via window.location.href (supported across Android & iOS)
 * 2. If Capacitor native app is active, invokes native system intent
 * 3. Copies phone number to clipboard as instant fallback for desktop users
 */
export function initiateDirectCall(rawPhone: string, _contactLabel: string = 'Emergency Contact'): { phone: string; copied: boolean } {
  const cleanPhone = sanitizePhoneNumber(rawPhone);
  const telUrl = `tel:${cleanPhone}`;

  let copied = false;
  if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(cleanPhone).then(() => {
      copied = true;
    }).catch(() => {});
  }

  if (typeof window !== 'undefined') {
    // Check if running in Capacitor native environment
    const isCapacitor = Boolean((window as any).Capacitor);
    if (isCapacitor) {
      window.open(telUrl, '_system');
    } else {
      // Standard mobile browser & PWA: location.href is universally supported for tel:
      window.location.href = telUrl;
    }
  }

  return { phone: cleanPhone, copied };
}

/**
 * Dispatches an instant WhatsApp SOS message with zero intermediate landing page delay
 * On mobile/touch devices: uses direct native 'whatsapp://send' protocol to open WhatsApp instantly
 * On desktop: falls back to https://api.whatsapp.com/send
 */
export function dispatchInstantWhatsApp(phone: string | undefined, messageText: string): void {
  if (typeof window === 'undefined') return;

  const encodedText = encodeURIComponent(messageText);
  let cleanDigits = phone ? phone.replace(/\D/g, '') : '';
  if (cleanDigits.length === 10) {
    cleanDigits = `91${cleanDigits}`;
  }

  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (window.innerWidth <= 768);

  if (isMobile) {
    // Deep-link directly into WhatsApp application (bypasses wa.me browser landing page)
    const deepLink = cleanDigits.length >= 10
      ? `whatsapp://send?phone=${cleanDigits}&text=${encodedText}`
      : `whatsapp://send?text=${encodedText}`;
    
    // Attempt instant deep link
    window.location.href = deepLink;

    // Safety fallback: only open web link if WhatsApp app did not take over and page is still active
    setTimeout(() => {
      if (typeof document !== 'undefined' && !document.hidden) {
        const fallbackUrl = cleanDigits.length >= 10
          ? `https://api.whatsapp.com/send?phone=${cleanDigits}&text=${encodedText}`
          : `https://api.whatsapp.com/send?text=${encodedText}`;
        window.open(fallbackUrl, '_blank');
      }
    }, 1400);
  } else {
    // Desktop: Open WhatsApp Web / WhatsApp Desktop
    const webUrl = cleanDigits.length >= 10
      ? `https://web.whatsapp.com/send?phone=${cleanDigits}&text=${encodedText}`
      : `https://api.whatsapp.com/send?text=${encodedText}`;
    window.open(webUrl, '_blank');
  }
}
