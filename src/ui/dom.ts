/**
 * Tiny DOM builder. All text goes through text nodes / textContent, never innerHTML, so game data
 * (card names, log lines, seeds typed by the player) can never inject markup.
 */

export type Child = Node | string | number | false | null | undefined;

export interface Props {
  class?: string;
  id?: string;
  /** Plain text content (applied before children). */
  text?: string;
  dataset?: Record<string, string | number | undefined>;
  style?: Partial<Record<string, string>>;
  /** Event listeners by event name. */
  on?: Record<string, (event: Event) => void>;
  /** `aria-*` attributes without the prefix, e.g. `{ label: 'Close' }` becomes `aria-label`. Booleans render as "true"/"false" (both are meaningful, e.g. aria-pressed); `undefined` omits the attribute. */
  aria?: Record<string, string | number | boolean | undefined>;
  [attr: string]: unknown;
}

const PROPERTY_KEYS = new Set(['disabled', 'value', 'checked', 'min', 'max', 'step', 'maxLength', 'tabIndex', 'type', 'placeholder', 'readOnly']);

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props?: Props | null,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === null || value === false) continue;
      switch (key) {
        case 'class': el.className = String(value); break;
        case 'text': el.textContent = String(value); break;
        case 'dataset':
          for (const [k, v] of Object.entries(value as Record<string, unknown>)) if (v !== undefined) el.dataset[k] = String(v);
          break;
        case 'style':
          for (const [k, v] of Object.entries(value as Record<string, string | undefined>)) if (v !== undefined) el.style.setProperty(k, v);
          break;
        case 'on':
          for (const [name, handler] of Object.entries(value as Record<string, EventListener>)) el.addEventListener(name, handler);
          break;
        case 'aria':
          for (const [k, v] of Object.entries(value as Record<string, unknown>)) if (v !== undefined) el.setAttribute(`aria-${k}`, String(v));
          break;
        default:
          if (PROPERTY_KEYS.has(key)) (el as unknown as Record<string, unknown>)[key] = value;
          else el.setAttribute(key, value === true ? '' : String(value));
      }
    }
  }
  append(el, children);
  return el;
}

export function append(parent: Node, children: Child[]): void {
  for (const child of children) {
    if (child === undefined || child === null || child === false) continue;
    parent.appendChild(typeof child === 'string' || typeof child === 'number' ? document.createTextNode(String(child)) : child);
  }
}

/** Replaces all children of `parent`. */
export function setChildren(parent: Element, ...children: Child[]): void {
  parent.replaceChildren();
  append(parent, children);
}

/** A fragment holding the given children (handy for returning several siblings). */
export function fragment(...children: Child[]): DocumentFragment {
  const f = document.createDocumentFragment();
  append(f, children);
  return f;
}
