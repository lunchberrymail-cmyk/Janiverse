import type { SpindleModalHandle } from 'lumiverse-spindle-types';

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], summary, [tabindex="0"]';

/**
 * Lumiverse's extension modals are plain elements: no dialog role, Escape, Tab loop or focus return.
 * Call this right after showModal. `canClose` may refuse Escape, for example to protect a draft.
 */
export function manageDialog(modal: SpindleModalHandle, label: string, canClose: () => boolean = () => true) {
  const root = modal.root, doc = root.ownerDocument, previousFocus = doc.activeElement as HTMLElement | null;
  root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true');
  if (!root.hasAttribute('aria-label')) root.setAttribute('aria-label', label);
  root.tabIndex = -1; root.style.outline = 'none';
  const keys = (event: KeyboardEvent) => {
    if (event.defaultPrevented) return;
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); if (canClose()) modal.dismiss(); return; }
    if (event.key !== 'Tab') return;
    const items = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(item => {
      if (item.tabIndex < 0 || item.closest('[hidden], fieldset:disabled')) return false;
      const collapsed = item.closest('details:not([open])'); return !collapsed || item === collapsed.firstElementChild;
    });
    const first = items[0], last = items.at(-1); if (!first || !last) return;
    if (event.shiftKey && (doc.activeElement === first || doc.activeElement === root)) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && doc.activeElement === last) { event.preventDefault(); first.focus(); }
  };
  root.addEventListener('keydown', keys);
  modal.onDismiss(() => { root.removeEventListener('keydown', keys); restoreFocus(root, previousFocus); });
  root.focus({ preventScroll: true });
}

/** Return focus to where it was, unless closing this window already handed it to another one. */
export function restoreFocus(root: HTMLElement, previous: HTMLElement | null) {
  const now = root.ownerDocument.activeElement;
  if (previous?.isConnected && (!now || now === root.ownerDocument.body || root.contains(now))) previous.focus({ preventScroll: true });
}
