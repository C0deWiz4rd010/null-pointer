/** Coarse category of an enemy intent, used by the renderer to telegraph threats on the board. */
export type IntentKind = 'attack' | 'debuff' | 'defend' | 'move' | 'idle';

/**
 * Classifies the intent strings produced by the engine. Every enemy intent mentions what it does
 * ("... 6 damage", "gain 8 armor", "ADVANCE :: close distance"), so a keyword match is enough.
 */
export function classifyIntent(text: string): IntentKind {
  const t = text.toLowerCase();
  if (t === 'idle' || t.includes('halted') || t.includes('interrupted') || t.includes('stall')) return 'idle';
  if (t.includes('rooted') || t.startsWith('advance') || t.startsWith('reposition') || t.startsWith('spread') || t.includes('moving closer')) return 'move';
  if (/\d+x?\s*(damage|dmg)/.test(t) || t.includes('damage')) return 'attack';
  if (t.includes('armor') || t.includes('restore') || t.includes('heal')) return 'defend';
  if (t.includes('vulnerable') || t.includes('burn') || t.includes('root') || t.includes('curse') || t.includes('scan') || t.includes('drained')) return 'debuff';
  return 'idle';
}
