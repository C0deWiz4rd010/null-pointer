import type { AppState } from './appState';
import type { CursorDirection } from '../renderer/boardAim';

export type ModalKind = 'help' | 'settings' | 'deck' | 'confirm';

export type KeyAction =
  | { type: 'none' }
  | { type: 'help' }
  | { type: 'settings' }
  | { type: 'mute' }
  | { type: 'closeModal' }
  | { type: 'deck' }
  | { type: 'endTurn' }
  | { type: 'ability' }
  | { type: 'card'; index: number }
  | { type: 'cancel' }
  | { type: 'undo' }
  | { type: 'log' }
  | { type: 'closeLog' }
  | { type: 'cursor'; direction: CursorDirection }
  | { type: 'confirm' }
  | { type: 'screen'; key: string };

export interface KeyInput {
  key: string;
  ctrl?: boolean;
  alt?: boolean;
  meta?: boolean;
  /** True while the user types into a text field or drags a slider. */
  typing?: boolean;
  /** Auto-repeat of a held key. */
  repeat?: boolean;
}

export interface KeyContext {
  state: AppState;
  modal: ModalKind | null;
  /** Keys the active screen handles (lower-case). */
  screenKeys: ReadonlySet<string>;
  hasSelection: boolean;
  logOpen?: boolean;
  /** The keyboard cursor is on the board (and no button has been focused since). */
  hasCursor?: boolean;
}

const ARROWS: Record<string, CursorDirection> = { arrowleft: 'left', arrowright: 'right', arrowup: 'up', arrowdown: 'down' };

/** Number of cards a hand can hold at most (nvidia module: 6). */
const MAX_HAND_KEYS = 6;

/**
 * Pure routing of a key press to an action, depending on where the player is. Keeping this
 * separate from the DOM makes the rules (and the old bugs around D and Esc) unit-testable.
 */
export function resolveKey(input: KeyInput, ctx: KeyContext): KeyAction {
  if (input.typing) return { type: 'none' };
  if ((input.ctrl || input.meta) && !input.alt && !input.repeat && input.key.toLowerCase() === 'z' && ctx.state === 'combat' && !ctx.modal) return { type: 'undo' };
  if (input.ctrl || input.alt || input.meta) return { type: 'none' };
  // Holding a key must never end several turns or play several cards.
  if (input.repeat) return { type: 'none' };

  const key = input.key.toLowerCase();

  if (key === '?') return { type: 'help' };

  if (ctx.modal) {
    if (key === 'escape') return { type: 'closeModal' };
    if (key === 'd' && ctx.modal === 'deck') return { type: 'closeModal' };
    if (key === 'o' && ctx.modal === 'settings') return { type: 'closeModal' };
    if (key === 'm') return { type: 'mute' };
    return { type: 'none' };
  }

  if (key === 'm') return { type: 'mute' };
  if (key === 'o') return { type: 'settings' };

  if (ctx.state === 'combat') {
    if (/^[1-9]$/.test(key)) {
      const n = Number(key);
      return n <= MAX_HAND_KEYS ? { type: 'card', index: n - 1 } : { type: 'none' };
    }
    if (key === 'e') return { type: 'endTurn' };
    if (key === 'q') return { type: 'ability' };
    if (key === 'd') return { type: 'deck' };
    if (key === 'u') return { type: 'undo' };
    if (key === 'l') return { type: 'log' };
    if (key in ARROWS) return { type: 'cursor', direction: ARROWS[key] };
    if (key === 'enter' && ctx.hasCursor) return { type: 'confirm' };
    if (key === 'escape' && ctx.logOpen) return { type: 'closeLog' };
    if (key === 'escape') return ctx.hasSelection || ctx.hasCursor ? { type: 'cancel' } : { type: 'none' };
    return { type: 'none' };
  }

  if (ctx.screenKeys.has(key)) return { type: 'screen', key };
  if (key === 'd' && ctx.state !== 'module-select' && ctx.state !== 'gameover' && ctx.state !== 'victory') return { type: 'deck' };
  return { type: 'none' };
}
