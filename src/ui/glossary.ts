import { getLang, t, type I18nKey } from '../i18n';

/** Player-facing explanations of the game's keywords, shown as tooltips wherever the words appear. */

export const GLOSSARY_KEYS = [
  'cpu', 'armor', 'hp', 'burn', 'root', 'vulnerable', 'regen', 'shieldbreak', 'stack', 'exhaust', 'ephemeral', 'heap', 'drop', 'draw',
  'drain', 'push', 'pull', 'intent', 'phase2', 'chain', 'cycles', 'aoe', 'relic', 'field',
  'leak', 'revive', 'fork', 'guard', 'service',
] as const;

export type GlossaryKey = (typeof GLOSSARY_KEYS)[number];

export interface GlossaryEntry {
  title: string;
  text: string;
}

export function isGlossaryKey(key: string): key is GlossaryKey {
  return (GLOSSARY_KEYS as readonly string[]).includes(key);
}

/** Entry in the active language, or undefined for unknown keys. */
export function glossaryEntry(key: string): GlossaryEntry | undefined {
  if (!isGlossaryKey(key)) return undefined;
  return { title: t(`gl.${key}.title` as I18nKey), text: t(`gl.${key}.text` as I18nKey) };
}

/** Keywords that are highlighted inside card text. Order matters: longer phrases first. */
const KEYWORD_ORDER: readonly GlossaryKey[] = [
  'shieldbreak', 'vulnerable', 'burn', 'regen', 'root', 'armor', 'stack', 'exhaust', 'heap', 'drop', 'drain', 'cpu', 'draw', 'push', 'pull',
];

interface Rule {
  key: GlossaryKey;
  pattern: RegExp;
}

const ruleCache = new Map<string, Rule[]>();

function rules(): Rule[] {
  const lang = getLang();
  let cached = ruleCache.get(lang);
  if (!cached) {
    cached = KEYWORD_ORDER.map((key) => ({ key, pattern: new RegExp(t(`kw.${key}` as I18nKey), 'i') }));
    ruleCache.set(lang, cached);
  }
  return cached;
}

export type TextPart = { text: string; term?: GlossaryKey };

/**
 * Splits `text` into plain parts and glossary keywords so the UI can wrap keywords in hoverable
 * spans. Pure and deterministic; concatenating all `text` fields restores the input exactly.
 */
export function keywordize(text: string): TextPart[] {
  const active = rules();
  const parts: TextPart[] = [];
  let rest = text;
  while (rest.length > 0) {
    let best: { index: number; length: number; key: GlossaryKey } | null = null;
    for (const rule of active) {
      const m = rule.pattern.exec(rest);
      if (m && m[0].length > 0 && (best === null || m.index < best.index || (m.index === best.index && m[0].length > best.length))) {
        best = { index: m.index, length: m[0].length, key: rule.key };
      }
    }
    if (!best) {
      parts.push({ text: rest });
      break;
    }
    if (best.index > 0) parts.push({ text: rest.slice(0, best.index) });
    parts.push({ text: rest.slice(best.index, best.index + best.length), term: best.key });
    rest = rest.slice(best.index + best.length);
  }
  return parts;
}
