export const OPENING_SEEN_STORAGE_KEY = 'surakshit_opening_seen_v1';

const SHARED_LINK_PARAMS = [
  'from',
  'to',
  'origin',
  'dest',
  'share',
  'invite',
  'trip',
  'mode',
  'role',
  'route',
  'beta',
  'lat',
  'lng'
] as const;

export function isSharedRouteLink(search: string, pathname: string = '/'): boolean {
  if (pathname && /^\/(jugnu|share|guardian)(\/|$)/i.test(pathname)) {
    return true;
  }
  if (!search) return false;
  const params = new URLSearchParams(search);
  return SHARED_LINK_PARAMS.some((key) => {
    const val = params.get(key);
    return val !== null && val.trim().length > 0;
  });
}

export function hasSeenOpeningPage(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    return window.localStorage.getItem(OPENING_SEEN_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function markOpeningPageSeen(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(OPENING_SEEN_STORAGE_KEY, '1');
    }
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

export function shouldShowOpeningPage(
  search: string = typeof window !== 'undefined' ? window.location.search : '',
  pathname: string = typeof window !== 'undefined' ? window.location.pathname : '/'
): boolean {
  if (isSharedRouteLink(search, pathname)) return false;
  return !hasSeenOpeningPage();
}
