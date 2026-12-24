/** A finger that rests this long asks for an explanation instead of clicking. */
const HOLD_MS = 400;
/** A finger never lies perfectly still. */
const SLACK_PX = 10;

/**
 * Calls `hold` when a finger rests on `el`, and again while it then slides on. If `hold` had
 * something to show, the click that the browser sends on release is swallowed.
 */
export function onLongPress(el: HTMLElement, hold: (clientX: number, clientY: number, sliding: boolean) => boolean): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let start = { x: 0, y: 0 };
  let held = false;
  let swallow = false;
  let finger = false;

  el.addEventListener('pointerdown', (e) => {
    clearTimeout(timer);
    held = swallow = false;
    finger = e.pointerType === 'touch';
    if (e.pointerType !== 'touch' || !e.isPrimary) return;
    start = { x: e.clientX, y: e.clientY };
    timer = setTimeout(() => { held = swallow = hold(start.x, start.y, false); }, HOLD_MS);
  });
  el.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'touch' || !e.isPrimary) return;
    if (held) hold(e.clientX, e.clientY, true);
    else if (Math.hypot(e.clientX - start.x, e.clientY - start.y) >= SLACK_PX) clearTimeout(timer);
  });
  for (const end of ['pointerup', 'pointercancel', 'pointerleave'] as const) {
    el.addEventListener(end, () => { clearTimeout(timer); held = false; });
  }
  el.addEventListener('click', (e) => {
    if (swallow) e.stopImmediatePropagation();
    swallow = false;
  }, true);
  // Android opens its context menu on a long press, sometimes before `HOLD_MS`. It is no right click.
  el.addEventListener('contextmenu', (e) => {
    if (!finger) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  });
}
