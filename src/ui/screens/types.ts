/** Key (lower-case `KeyboardEvent.key`) -> handler. */
export type KeyMap = Record<string, () => void>;

/** What a screen builder returns. The app mounts `el` and routes `keys` through the keyboard controller. */
export interface Screen {
  el: HTMLElement;
  keys: KeyMap;
}

/** Letter shortcuts used by choice screens (map nodes, event options, rest options). */
export const CHOICE_KEYS = ['a', 'b', 'c'] as const;
