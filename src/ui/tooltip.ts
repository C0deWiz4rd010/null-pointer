import { glossaryEntry } from './glossary';
import { h, setChildren } from './dom';

export interface Rect { left: number; top: number; width: number; height: number }
export interface Size { w: number; h: number }

/**
 * Positions a tooltip below its anchor (or above when there is no room), centered, and clamped
 * into the viewport with a margin. `above` prefers the other side.
 */
export function placeTooltip(anchor: Rect, tip: Size, viewport: Size, margin = 8, gap = 10, above = false): { x: number; y: number } {
  let x = anchor.left + anchor.width / 2 - tip.w / 2;
  x = Math.max(margin, Math.min(x, viewport.w - tip.w - margin));
  const over = anchor.top - tip.h - gap;
  const under = anchor.top + anchor.height + gap;
  let y = above ? (over < margin ? under : over) : under + tip.h > viewport.h - margin ? over : under;
  y = Math.max(margin, Math.min(y, viewport.h - tip.h - margin));
  return { x, y };
}

const LONG_PRESS_MS = 450;
const TOUCH_AUTOHIDE_MS = 3200;

/**
 * One shared tooltip element. Elements opt in with `data-gloss="<glossary key>"` or with
 * `data-tip-title` / `data-tip`. Works with mouse hover, keyboard focus and touch long-press.
 */
export class TooltipManager {
  readonly el: HTMLElement;
  private readonly title: HTMLElement;
  private readonly body: HTMLElement;
  private pressTimer: ReturnType<typeof setTimeout> | null = null;
  private hideTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly root: HTMLElement) {
    this.title = h('div', { class: 'tooltip-title' });
    this.body = h('div', { class: 'tooltip-body' });
    this.el = h('div', { class: 'tooltip hidden', role: 'tooltip', id: 'np-tooltip' }, this.title, this.body);
  }

  attach(): void {
    const find = (target: EventTarget | null): HTMLElement | null =>
      target instanceof Element ? target.closest<HTMLElement>('[data-gloss], [data-tip]') : null;

    this.root.addEventListener('pointerover', (e) => {
      if ((e as PointerEvent).pointerType === 'touch') return;
      const el = find(e.target);
      if (el) this.showFor(el);
    });
    this.root.addEventListener('pointerout', (e) => {
      if ((e as PointerEvent).pointerType === 'touch') return;
      if (find(e.target)) this.hide();
    });
    let finger = false;
    this.root.addEventListener('pointerdown', (e) => { finger = (e as PointerEvent).pointerType === 'touch'; }, true);
    this.root.addEventListener('keydown', () => { finger = false; }, true);
    this.root.addEventListener('focusin', (e) => {
      const el = find(e.target);
      // A tap also moves the focus, but it asks for the button, not for its explanation.
      if (el && !finger) this.showFor(el);
    });
    this.root.addEventListener('focusout', () => this.hide());

    this.root.addEventListener('pointerdown', (e) => {
      if ((e as PointerEvent).pointerType !== 'touch') return;
      const el = find(e.target);
      this.clearTimers();
      if (!el) { this.hide(); return; }
      this.pressTimer = setTimeout(() => {
        this.showFor(el);
        this.hideTimer = setTimeout(() => this.hide(), TOUCH_AUTOHIDE_MS);
      }, LONG_PRESS_MS);
    });
    const cancelPress = () => { if (this.pressTimer) { clearTimeout(this.pressTimer); this.pressTimer = null; } };
    this.root.addEventListener('pointerup', cancelPress);
    this.root.addEventListener('pointercancel', cancelPress);
    window.addEventListener('scroll', () => this.hide(), true);
  }

  /** Resolves the text for an element and shows it next to the element. */
  showFor(el: HTMLElement): void {
    const key = el.dataset.gloss;
    const entry = key ? glossaryEntry(key) : undefined;
    const title = entry?.title ?? el.dataset.tipTitle ?? '';
    const text = entry?.text ?? el.dataset.tip ?? '';
    if (!title && !text) return;
    this.display(title, text, el.getBoundingClientRect());
  }

  /** Shows arbitrary content near a point (used for hexes on the canvas). */
  showAtPoint(x: number, y: number, title: string, text: string): void {
    this.display(title, text, { left: x, top: y, width: 0, height: 0 } as DOMRect);
  }

  /** Small label with the result of an aimed card. It sits above `area` (the hexes that are hit), or below, never on it if there is room. */
  showResult(area: Rect, text: string): void {
    this.display('', text, area, true);
  }

  hide(): void {
    this.clearTimers();
    this.el.classList.add('hidden');
  }

  isShowing(): boolean {
    return !this.el.classList.contains('hidden');
  }

  private display(title: string, text: string, anchor: Rect, result = false): void {
    this.el.classList.toggle('is-result', result);
    setChildren(this.title, title);
    this.title.hidden = title === '';
    setChildren(this.body, text);
    this.el.classList.remove('hidden');
    const size = { w: this.el.offsetWidth || 240, h: this.el.offsetHeight || 60 };
    const { x, y } = placeTooltip(anchor, size, { w: window.innerWidth, h: window.innerHeight }, 8, 10, result);
    this.el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }

  private clearTimers(): void {
    if (this.pressTimer) clearTimeout(this.pressTimer);
    if (this.hideTimer) clearTimeout(this.hideTimer);
    this.pressTimer = null;
    this.hideTimer = null;
  }
}
