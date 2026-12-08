import type React from 'react';

/** Makes a non-button element activate on Enter / Space like a native button. */
export function keyActivate(fn: () => void) {
  return (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      fn();
    }
  };
}
