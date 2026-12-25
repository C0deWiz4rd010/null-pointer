/** A card leaves the hand once the pointer moved this far; less is a click. */
const START_PX = 12;

export interface CardDragActions {
  /** The card with this uid was picked up. False: it cannot be played now, and stays where it is. */
  lift: (uid: string) => boolean;
  /** The card is held above this point of the window; `overHand` means that letting go would put it back. */
  move: (clientX: number, clientY: number, overHand: boolean) => void;
  /** True if the held card can be played on what lies under this point. */
  aims: (clientX: number, clientY: number) => boolean;
  /** Let go above the board. */
  drop: (clientX: number, clientY: number) => void;
  /** Put back: over the hand, with Escape or because the browser took the pointer away. */
  cancel: () => void;
}

interface Press { id: number; uid: string; card: HTMLElement; x: number; y: number; touch: boolean; /** Where the card was, raised as it is under the mouse. */ home: DOMRect }

/**
 * Lets the player pull a card out of the hand and drop it on the board. Clicks and taps stay as they are. A finger that
 * moves sideways scrolls the hand on phones, only one that moves up pulls the card (see `touch-action` in styles.css).
 */
export class CardDrag {
  private press: Press | null = null;
  private ghost: HTMLElement | null = null;
  private swallow = false;

  constructor(private readonly hand: HTMLElement, private readonly layer: HTMLElement, private readonly actions: CardDragActions) {
    hand.addEventListener('pointerdown', (e) => {
      this.swallow = false;
      if (this.ghost || !e.isPrimary || e.button !== 0) return;
      const card = (e.target as Element).closest<HTMLButtonElement>('.hand-grid .card');
      const uid = card?.dataset.cardUid;
      this.press = card && uid && !card.disabled ? { id: e.pointerId, uid, card, x: e.clientX, y: e.clientY, touch: e.pointerType === 'touch', home: card.getBoundingClientRect() } : null;
    });
    // On the document: the hand is built anew while a card is held.
    document.addEventListener('pointermove', (e) => { if (e.pointerId === this.press?.id) this.moved(e.clientX, e.clientY); });
    document.addEventListener('pointerup', (e) => { if (e.pointerId === this.press?.id) this.released(e.clientX, e.clientY); });
    document.addEventListener('pointercancel', (e) => { if (e.pointerId === this.press?.id) this.stop(); });
    window.addEventListener('blur', () => this.stop());
    document.addEventListener('keydown', (e) => {
      if (!this.ghost) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === 'Escape') this.stop();
    }, { capture: true });
    // The right button cancels here as everywhere.
    document.addEventListener('contextmenu', (e) => {
      if (!this.ghost) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      this.stop();
    }, { capture: true });
    // The browser sends a click after the release if the pointer is still over the element it went down on.
    document.addEventListener('click', (e) => {
      if (!this.swallow) return;
      this.swallow = false;
      e.preventDefault();
      e.stopImmediatePropagation();
    }, { capture: true });
  }

  get active(): boolean {
    return this.ghost !== null;
  }

  /** Puts a held card back. */
  stop(): void {
    const held = this.ghost !== null;
    this.end();
    if (held) this.actions.cancel();
  }

  private moved(x: number, y: number): void {
    const { press } = this;
    if (!press) return;
    if (!this.ghost) {
      const [dx, dy] = [x - press.x, y - press.y];
      if (Math.hypot(dx, dy) < START_PX || (press.touch && -dy < Math.abs(dx))) return;
      const face = press.card.cloneNode(true) as HTMLElement;
      const width = press.card.offsetWidth;
      const height = press.card.offsetHeight;
      if (!this.actions.lift(press.uid)) { this.press = null; return; }
      face.classList.add('is-held');
      face.classList.remove('selected');
      face.setAttribute('aria-hidden', 'true');
      face.tabIndex = -1;
      for (const name of ['cardUid', 'focusKey']) delete face.dataset[name];
      face.style.width = `${width}px`;
      face.style.height = `${height}px`;
      // Dressed like the cards in the hand, whose looks depend on the window.
      this.ghost = face;
      const sheet = document.createElement('div');
      sheet.className = 'hand-grid held-card';
      sheet.append(face);
      this.layer.append(sheet);
    }
    const overHand = this.overHand(x, y);
    this.ghost.style.translate = `${x}px ${y}px`;
    this.ghost.classList.toggle('is-over-board', !overHand);
    this.actions.move(x, y, overHand);
  }

  private released(x: number, y: number): void {
    if (!this.ghost) { this.press = null; return; }
    const back = this.overHand(x, y);
    this.end();
    this.swallow = true;
    setTimeout(() => { this.swallow = false; }, 0);
    if (back) this.actions.cancel();
    else this.actions.drop(x, y);
  }

  /**
   * Letting go here puts the card back: over the hand, outside the window and where the card itself was. A raised card
   * covers part of the board in low windows, so a target behind it counts as the target.
   */
  private overHand(x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) return true;
    if (y > this.hand.getBoundingClientRect().top + 24) return true;
    const home = this.press?.home;
    return home !== undefined && x >= home.left && x <= home.right && y >= home.top && y <= home.bottom && !this.actions.aims(x, y);
  }

  private end(): void {
    this.ghost?.parentElement?.remove();
    this.ghost = null;
    this.press = null;
  }
}
