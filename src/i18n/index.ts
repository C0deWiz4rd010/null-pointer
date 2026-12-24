import { de } from './de';
import { en, type I18nKey } from './en';

export type Lang = 'en' | 'de';
export const LANGS: readonly Lang[] = ['en', 'de'];
export type { I18nKey };

const DICTIONARIES: Record<Lang, Record<I18nKey, string>> = { en, de };

let current: Lang = 'en';
const listeners = new Set<(lang: Lang) => void>();

export function isLang(value: unknown): value is Lang {
  return value === 'en' || value === 'de';
}

export function getLang(): Lang {
  return current;
}

export function setLang(lang: Lang): void {
  if (lang === current) return;
  current = lang;
  if (typeof document !== 'undefined') document.documentElement.lang = lang;
  for (const listener of listeners) listener(lang);
}

/** Subscribes to language changes. Returns an unsubscribe function. */
export function onLangChange(listener: (lang: Lang) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Picks the stored language, else the browser language (German if it starts with "de"), else English. */
export function detectLang(stored?: unknown, browser?: string): Lang {
  if (isLang(stored)) return stored;
  const code = (browser ?? (typeof navigator !== 'undefined' ? navigator.language : '') ?? '').toLowerCase();
  return code.startsWith('de') ? 'de' : 'en';
}

export type Params = Record<string, string | number>;

/** Replaces `{name}` placeholders. Unknown placeholders stay visible, which makes mistakes easy to spot. */
export function interpolate(template: string, params?: Params): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match));
}

export function t(key: I18nKey, params?: Params): string {
  return interpolate(DICTIONARIES[current][key] ?? en[key], params);
}

/** Dictionary access for tests and tooling. */
export function dictionary(lang: Lang): Record<I18nKey, string> {
  return DICTIONARIES[lang];
}
