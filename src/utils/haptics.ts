let hasTappedFallback = false;

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  const markTapped = () => {
    hasTappedFallback = true;
  };
  window.addEventListener('pointerdown', markTapped, { once: true, capture: true, passive: true });
  window.addEventListener('keydown', markTapped, { once: true, capture: true, passive: true });
}

/**
 * Checks whether the frame has received a real user tap/gesture.
 */
export function hasUserTapped(): boolean {
  if (typeof navigator !== 'undefined') {
    const ua = (navigator as Navigator & { userActivation?: { hasBeenActive?: boolean } }).userActivation;
    if (ua && typeof ua.hasBeenActive === 'boolean') {
      return ua.hasBeenActive;
    }
  }
  return hasTappedFallback;
}

/**
 * Triggers haptic vibration strictly after a user tap/gesture so browsers never block
 * or log interventions on automatic loads/timers.
 */
export function safeVibrate(pattern: number | number[]): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
    return false;
  }
  if (!hasUserTapped()) {
    return false;
  }
  try {
    return Boolean(navigator.vibrate(pattern));
  } catch {
    return false;
  }
}
