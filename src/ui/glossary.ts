/** Player-facing explanations of the game's keywords. Shown as tooltips wherever the words appear. */

export interface GlossaryEntry {
  title: string;
  text: string;
}

export const GLOSSARY: Readonly<Record<string, GlossaryEntry>> = {
  cpu: { title: 'CPU', text: 'Your energy. Every card costs CPU; it refills at the start of each round. Unspent CPU is lost.' },
  armor: { title: 'Armor', text: 'Absorbs damage before HP. Armor is removed at the start of each round.' },
  hp: { title: 'HP', text: 'Your integrity. At 0 the run ends. HP carries over between fights; rest sites and repairs restore it.' },
  burn: { title: 'Burn', text: 'Deals damage at the start of every turn while it lasts. Stacks in strength.' },
  root: { title: 'Root', text: 'The target cannot move or use movement cards.' },
  vulnerable: { title: 'Vulnerable', text: 'Takes 50% more damage per stack (max 2 stacks).' },
  regen: { title: 'Regen', text: 'Restores HP at the start of every turn while it lasts.' },
  shieldbreak: { title: 'Shield Break', text: 'Strips existing armor and prevents gaining more while active.' },
  stack: { title: 'Stack', text: 'A pile of entries you build with PUSH-type cards. POP and LOOP turn it into damage. More than 8 entries overflows for 20 damage to you.' },
  exhaust: { title: 'Exhaust', text: 'Removed from your deck permanently once played. Powerful, but once per run.' },
  draw: { title: 'Draw', text: 'Take cards from your draw pile into your hand. When it is empty the discard pile is reshuffled.' },
  drain: { title: 'Drain', text: 'Removes enemy CPU this round. A drained enemy performs a weaker version of its attack.' },
  push: { title: 'Push', text: 'Moves the target away from you. Bad hexes (like 0xFF) can hurt, good ones can help.' },
  pull: { title: 'Pull', text: 'Drags the target toward you.' },
  intent: { title: 'Intent', text: 'What the enemy will do next turn. Red dashes are attacks, yellow dashes are debuffs.' },
  phase2: { title: 'Phase 2', text: 'Below 50% HP, enemies switch to a stronger pattern.' },
  chain: { title: 'Chain', text: 'Counts the cards you played this turn.' },
  cycles: { title: 'Cycles', text: 'Currency earned by winning fights. Spend it in the Black Market.' },
  aoe: { title: 'Area', text: 'Hits every enemy within the blast range of the chosen hex.' },
  relic: { title: 'Relic', text: 'A permanent passive bonus that lasts for the whole run.' },
  field: { title: 'Field zone', text: 'Special hexes (0x0D, 0x0A, 0x80, 0x00, 0xFF, 0x7F) with their own rules. Hover them on the board.' },
};

interface KeywordRule {
  key: keyof typeof GLOSSARY;
  pattern: RegExp;
}

/** Order matters: longer phrases first. Word boundaries keep "armor" out of "armory". */
const RULES: readonly KeywordRule[] = [
  { key: 'shieldbreak', pattern: /\bshield[ -]?break\b/i },
  { key: 'vulnerable', pattern: /\bvulnerable\b/i },
  { key: 'burn', pattern: /\bburn(?:s|ing)?\b/i },
  { key: 'regen', pattern: /\bregen\b/i },
  { key: 'root', pattern: /\broot(?:ed)?\b/i },
  { key: 'armor', pattern: /\barmor\b/i },
  { key: 'stack', pattern: /\bstack(?:ed)?\b/i },
  { key: 'exhaust', pattern: /\bexhaust(?:s|ed)?\b/i },
  { key: 'drain', pattern: /\bdrain(?:s|ed)?\b/i },
  { key: 'cpu', pattern: /\bCPU\b/ },
  { key: 'draw', pattern: /\bdraw\b/i },
  { key: 'push', pattern: /\bpush(?:es)?\b/i },
  { key: 'pull', pattern: /\bpull\b/i },
];

export type TextPart = { text: string; term?: keyof typeof GLOSSARY };

/**
 * Splits `text` into plain parts and glossary keywords so the UI can wrap keywords in hoverable
 * spans. Pure and deterministic; concatenating all `text` fields restores the input exactly.
 */
export function keywordize(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let rest = text;
  while (rest.length > 0) {
    let best: { index: number; length: number; key: keyof typeof GLOSSARY } | null = null;
    for (const rule of RULES) {
      const m = rule.pattern.exec(rest);
      if (m && (best === null || m.index < best.index || (m.index === best.index && m[0].length > best.length))) {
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
