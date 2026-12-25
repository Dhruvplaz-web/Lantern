/**
 * Lightweight shared accessibility manager for modal dialogs ([role="dialog"][aria-modal="true"]):
 *  - Traps Tab / Shift+Tab focus inside the topmost open modal.
 *  - Moves focus into newly opened modals and restores prior focus on close.
 *  - Closes open modals on Escape (unless marked data-no-escape="true") via their close button
 *    if the modal did not already close itself on Escape.
 */
const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function getVisibleDialogs(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]')).filter(
    (el) => el.offsetParent !== null || getComputedStyle(el).position === 'fixed'
  );
}

function getFocusable(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'
  );
}

export function installGlobalDialogA11y(): () => void {
  if (typeof document === 'undefined') return () => {};

  const openerStack = new WeakMap<HTMLElement, HTMLElement>();
  let activeDialogs = new Set<HTMLElement>(getVisibleDialogs());

  const syncDialogs = () => {
    const current = new Set(getVisibleDialogs());
    for (const dlg of current) {
      if (!activeDialogs.has(dlg)) {
        const prev = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        if (prev && !dlg.contains(prev)) openerStack.set(dlg, prev);
        const focusTarget = dlg.querySelector<HTMLElement>('[autofocus]') || getFocusable(dlg)[0] || dlg;
        if (!dlg.hasAttribute('tabindex')) dlg.setAttribute('tabindex', '-1');
        if (!dlg.contains(document.activeElement)) {
          requestAnimationFrame(() => focusTarget.focus({ preventScroll: true }));
        }
      }
    }
    for (const prevDlg of activeDialogs) {
      if (!current.has(prevDlg)) {
        const opener = openerStack.get(prevDlg);
        if (opener && opener.isConnected) {
          requestAnimationFrame(() => opener.focus({ preventScroll: true }));
        }
      }
    }
    activeDialogs = current;
  };

  const observer = new MutationObserver(syncDialogs);
  observer.observe(document.body, { childList: true, subtree: true });

  const onKeyDown = (e: KeyboardEvent) => {
    const dialogs = getVisibleDialogs();
    if (dialogs.length === 0) return;
    const topDialog = dialogs[dialogs.length - 1];

    if (e.key === 'Tab') {
      const items = getFocusable(topDialog);
      if (items.length === 0) {
        e.preventDefault();
        topDialog.focus({ preventScroll: true });
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey) {
        if (!active || active === first || !topDialog.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (!active || active === last || !topDialog.contains(active)) {
        e.preventDefault();
        first.focus();
      }
      return;
    }

    if (e.key === 'Escape' && !topDialog.hasAttribute('data-no-escape')) {
      window.setTimeout(() => {
        if (!topDialog.isConnected) return;
        const closeBtn = topDialog.querySelector<HTMLButtonElement>(
          'button[aria-label*="Close" i], button[title*="Close" i]'
        );
        closeBtn?.click();
      }, 0);
    }
  };

  document.addEventListener('keydown', onKeyDown);
  return () => {
    observer.disconnect();
    document.removeEventListener('keydown', onKeyDown);
  };
}
