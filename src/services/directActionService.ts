/**
 * Lantern - Universal Direct Call & Instant Messaging Dispatcher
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
 * Builds a clean, properly encoded WhatsApp URL (single source of truth across the app).
 * Normalizes 10-digit Indian numbers to `91XXXXXXXXXX`; omits `phone` to let the user pick a contact.
 */
export function buildWhatsAppHref(phone: string | undefined, messageText: string): string {
  const encodedText = encodeURIComponent(messageText);
  let cleanDigits = phone ? phone.replace(/\D/g, '') : '';
  if (cleanDigits.length === 10) {
    cleanDigits = `91${cleanDigits}`;
  } else if (cleanDigits.length === 11 && cleanDigits.startsWith('0')) {
    cleanDigits = `91${cleanDigits.slice(1)}`;
  }
  return cleanDigits.length >= 10
    ? `https://wa.me/${cleanDigits}?text=${encodedText}`
    : `https://wa.me/?text=${encodedText}`;
}

/**
 * Dispatches an instant WhatsApp SOS message with zero intermediate landing page delay
 * On mobile/touch devices: uses direct native 'whatsapp://send' protocol to open WhatsApp instantly
 * On desktop: falls back to https://wa.me (works with WhatsApp Desktop app or Web)
 */
export function dispatchInstantWhatsApp(phone: string | undefined, messageText: string): void {
  if (typeof window === 'undefined') return;

  const encodedText = encodeURIComponent(messageText);
  let cleanDigits = phone ? phone.replace(/\D/g, '') : '';
  if (cleanDigits.length === 10) {
    cleanDigits = `91${cleanDigits}`;
  } else if (cleanDigits.length === 11 && cleanDigits.startsWith('0')) {
    cleanDigits = `91${cleanDigits.slice(1)}`;
  }

  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (window.innerWidth <= 768);

  if (isMobile) {
    const deepLink = cleanDigits.length >= 10
      ? `whatsapp://send?phone=${cleanDigits}&text=${encodedText}`
      : `whatsapp://send?text=${encodedText}`;

    window.location.href = deepLink;

    setTimeout(() => {
      if (typeof document !== 'undefined' && !document.hidden) {
        const fallbackUrl = cleanDigits.length >= 10
          ? `https://api.whatsapp.com/send?phone=${cleanDigits}&text=${encodedText}`
          : `https://api.whatsapp.com/send?text=${encodedText}`;
        window.open(fallbackUrl, '_blank', 'noopener,noreferrer');
      }
    }, 1400);
  } else {
    window.open(buildWhatsAppHref(phone, messageText), '_blank', 'noopener,noreferrer');
  }
}
