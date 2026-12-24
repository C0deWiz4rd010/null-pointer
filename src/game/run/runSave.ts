import { cardById } from '../cards/cardById';
import type { RunStats } from '../combat/state';
import { RELIC_LIBRARY } from '../data/relics';
import { findEncounter } from '../data/encounters';
import { BOARDS } from '../data/boards';
import { MODULES } from './modules';
import { RULES_VERSION } from './rules';
import { MAX_ASCENSION, TOTAL_FLOORS, type MapNode, type NodeType } from './RunPlan';

export interface RunSave {
  /** Format of this object. */
  v: 1;
  /** Rules the run was played with; saves from before this field existed count as version 1. */
  rules: number;
  seed: string;
  resumeCount: number;
  moduleId: string;
  ascension: number;
  floorIndex: number;
  currentNode: MapNode;
  deck: string[];
  relics: string[];
  cycles: number;
  hp: number;
  bonusMaxHp: number;
  removalsThisRun: number;
  nullDerefArmed: boolean;
  runStats: RunStats;
  savedAt: number;
}

const NODE_TYPES: readonly NodeType[] = ['fight', 'elite', 'event', 'rest', 'shop', 'boss'];
const STAT_KEYS: ReadonlyArray<keyof RunStats> = [
  'totalDamageDealt', 'totalDamageTaken', 'totalCardsPlayed', 'totalRoundsSurvived', 'enemiesDefeated', 'highestSingleHit',
];

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** Whole number >= 0, or `fallback` for anything else. */
const count = (v: unknown, fallback = 0): number => (isNumber(v) && v >= 0 ? Math.floor(v) : fallback);
const strings = (v: unknown): string[] | null => (Array.isArray(v) && v.every((x) => typeof x === 'string') ? (v as string[]) : null);

function isKnownCard(id: string): boolean {
  try {
    cardById(id);
    return true;
  } catch {
    return false;
  }
}

function parseNode(raw: unknown): MapNode | null {
  if (!isObject(raw)) return null;
  const type = NODE_TYPES.find((n) => n === raw.type);
  if (!type) return null;
  const node: MapNode = { type };
  if (typeof raw.enemyId === 'string') node.enemyId = raw.enemyId;
  if (findEncounter(raw.encounterId as string | undefined)) node.encounterId = raw.encounterId as string;
  if (BOARDS.some((b) => b.id === raw.boardId)) node.boardId = raw.boardId as string;
  return node;
}

/**
 * Turns stored JSON into a usable run, or null. Everything a run cannot do without (seed, module,
 * deck, relics, floor, HP) must be valid; counters fall back to harmless values. Nothing here
 * touches the game state, so a damaged save can never leave a half-restored run behind.
 */
export function parseRunSave(raw: unknown): RunSave | null {
  if (!isObject(raw) || raw.v !== 1 || (raw.rules ?? 1) !== RULES_VERSION) return null;
  if (typeof raw.seed !== 'string' || raw.seed === '') return null;
  const mod = MODULES.find((m) => m.id === raw.moduleId);
  if (!mod) return null;

  const deck = strings(raw.deck);
  if (!deck || deck.length === 0 || !deck.every(isKnownCard)) return null;
  const relics = strings(raw.relics);
  if (!relics || !relics.every((id) => RELIC_LIBRARY.some((r) => r.id === id))) return null;

  // A run saved on the last floor would have nowhere to go.
  const { floorIndex, hp } = raw;
  if (!isNumber(floorIndex) || !Number.isInteger(floorIndex) || floorIndex < 0 || floorIndex >= TOTAL_FLOORS - 1) return null;
  if (!isNumber(hp)) return null;
  const currentNode = parseNode(raw.currentNode);
  if (!currentNode) return null;

  const stats = isObject(raw.runStats) ? raw.runStats : {};
  return {
    v: 1,
    rules: RULES_VERSION,
    seed: raw.seed,
    resumeCount: count(raw.resumeCount),
    moduleId: mod.id,
    ascension: Math.min(MAX_ASCENSION, count(raw.ascension)),
    floorIndex,
    currentNode,
    deck: [...deck],
    relics: [...new Set(relics)],
    cycles: count(raw.cycles),
    hp,
    bonusMaxHp: isNumber(raw.bonusMaxHp) ? Math.max(1 - mod.hp, Math.round(raw.bonusMaxHp)) : 0,
    removalsThisRun: count(raw.removalsThisRun),
    nullDerefArmed: raw.nullDerefArmed !== false,
    runStats: Object.fromEntries(STAT_KEYS.map((key) => [key, count(stats[key])])) as unknown as RunStats,
    savedAt: count(raw.savedAt),
  };
}
