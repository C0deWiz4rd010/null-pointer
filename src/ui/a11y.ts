import { h } from './dom';

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

/** Visible, focusable descendants of `root` in DOM order. */
export function focusables(root: HTMLElement): HTMLElement[] {
  // jsdom has no layout engine, so every element would look invisible there.
  const hasLayout = typeof navigator === 'undefined' || !navigator.userAgent.includes('jsdom');
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => !el.hasAttribute('hidden') && (!hasLayout || el.getClientRects().length > 0),
  );
}

/**
 * Keeps Tab / Shift+Tab inside `container`. Returns true if the event was handled.
 * Call from a keydown listener while a modal dialog is open.
 */
export function trapTab(container: HTMLElement, event: KeyboardEvent): boolean {
  if (event.key !== 'Tab') return false;
  const items = focusables(container);
  if (items.length === 0) {
    event.preventDefault();
    return true;
  }
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  if (event.shiftKey && (active === first || !container.contains(active))) {
    event.preventDefault();
    last.focus();
    return true;
  }
  if (!event.shiftKey && (active === last || !container.contains(active))) {
    event.preventDefault();
    first.focus();
    return true;
  }
  return false;
}

/** Moves focus into a freshly opened dialog (first button, or the dialog itself). */
export function focusFirst(container: HTMLElement): void {
  const target = container.querySelector<HTMLElement>('[data-autofocus]') ?? focusables(container)[0] ?? container;
  if (!target.hasAttribute('tabindex') && target === container) container.setAttribute('tabindex', '-1');
  target.focus({ preventScroll: true });
}

/** Position of the focused element among the container's focusable elements, or -1. */
export function captureFocusIndex(container: HTMLElement): number {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !container.contains(active)) return -1;
  return focusables(container).indexOf(active);
}

/** Re-focuses the element at `index` after the container's content was rebuilt. */
export function restoreFocusIndex(container: HTMLElement, index: number): void {
  if (index < 0) return;
  const items = focusables(container);
  items[Math.min(index, items.length - 1)]?.focus({ preventScroll: true });
}

/** Marks an element as a modal dialog labelled by `labelId`. */
export function makeDialog(el: HTMLElement, labelId: string): void {
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-labelledby', labelId);
}

/** Non-breaking space; appended to repeated messages so screen readers announce them again. */
const NBSP = String.fromCharCode(0xa0);

/** Polite live region for screen readers. Repeated identical messages are still announced. */
export class Announcer {
  readonly el: HTMLElement;
  private flip = false;
  private now: string[] = [];

  constructor() {
    this.el = h('div', { class: 'sr-only', role: 'status', aria: { live: 'polite', atomic: true } });
  }

  say(message: string): void {
    // Messages of the same moment are read together; the last one must not swallow the others.
    if (this.now.length === 0) setTimeout(() => { this.now = []; }, 0);
    if (this.now[this.now.length - 1] !== message) this.now.push(message);
    // Alternating a trailing space forces a change so identical messages are re-read.
    this.flip = !this.flip;
    this.el.textContent = this.now.join(' ') + (this.flip ? '' : NBSP);
  }
}

export interface FocusMemory {
  container: HTMLElement;
  data: DOMStringMap;
  index: number;
}

/** Remembers which control inside one of `containers` has the keyboard focus, before they are rebuilt. */
export function rememberFocus(containers: readonly HTMLElement[]): FocusMemory | null {
  const active = document.activeElement;
  const container = containers.find((c) => c.contains(active));
  if (!container || !(active instanceof HTMLElement)) return null;
  return { container, data: { ...active.dataset }, index: captureFocusIndex(container) };
}

/**
 * Puts the focus back: on the same card, on another playable copy once it was played, on the control
 * with the same `data-focus-key`, or on whatever is in the same place now.
 */
export function restoreFocus({ container, data, index }: FocusMemory): void {
  const find = (selector: string) => container.querySelector<HTMLElement>(selector);
  let target: HTMLElement | null = null;
  if (data.cardUid) {
    target = find(`[data-card-uid="${CSS.escape(data.cardUid)}"]`) ?? find(`[data-card-id="${CSS.escape(data.cardId ?? '')}"]:not(:disabled)`);
  } else if (data.focusKey) {
    target = find(`[data-focus-key="${CSS.escape(data.focusKey)}"]`);
  } else {
    restoreFocusIndex(container, index);
  }
  target?.focus({ preventScroll: true });
}
