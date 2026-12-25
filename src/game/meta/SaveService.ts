import { META_VERSION, defaultMeta, type MetaState } from './Meta';
import { sanitizeAudio } from '../../audio/audioSettings';
import { isFxLevel } from '../../core/fx';
import type { RunSave } from '../run/runSave';
import { parseRunSave } from '../run/runSave';

/** The subset of the Web Storage API the game needs (lets tests inject a fake). */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const META_KEY = 'null_pointer.meta';
const RUN_KEY = 'null_pointer.run';

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Brings arbitrary stored JSON into a valid MetaState. Missing or malformed fields fall back to
 * defaults, so older saves and hand-edited data never crash the game.
 */
export function migrateMeta(raw: unknown): MetaState {
  const base = defaultMeta();
  if (!isObject(raw)) return base;

  const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback);
  const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

  const totals = isObject(raw.totals) ? raw.totals : {};
  const settings = isObject(raw.settings) ? raw.settings : {};
  const unlocked = new Set([...base.unlockedModules, ...strings(raw.unlockedModules)]);

  const history = Array.isArray(raw.history)
    ? raw.history.filter(
        (r): r is MetaState['history'][number] =>
          isObject(r) && typeof r.moduleId === 'string' && typeof r.seed === 'string' && typeof r.won === 'boolean' && typeof r.floors === 'number',
      )
    : [];

  const daily: MetaState['daily'] = {};
  if (isObject(raw.daily)) {
    for (const [date, value] of Object.entries(raw.daily)) {
      if (isObject(value) && typeof value.floors === 'number' && typeof value.won === 'boolean') {
        daily[date] = { floors: value.floors, won: value.won };
      }
    }
  }

  return {
    v: META_VERSION,
    bounty: Math.floor(num(raw.bounty, 0)),
    unlockedModules: [...unlocked],
    maxAscension: Math.floor(num(raw.maxAscension, 0)),
    achievements: strings(raw.achievements),
    seen: strings(raw.seen),
    history,
    totals: {
      runs: Math.floor(num(totals.runs, 0)),
      wins: Math.floor(num(totals.wins, 0)),
      enemiesDefeated: Math.floor(num(totals.enemiesDefeated, 0)),
    },
    daily,
    settings: {
      muted: settings.muted === true,
      ...(isFxLevel(settings.fx) ? { fx: settings.fx } : {}),
      ...(isObject(settings.audio) ? { audio: sanitizeAudio(settings.audio) } : {}),
      ...(typeof settings.textScale === 'number' && Number.isFinite(settings.textScale)
        ? { textScale: Math.min(1.5, Math.max(0.85, settings.textScale)) }
        : {}),
      ...(settings.tutorialDone === true ? { tutorialDone: true } : {}),
      ...(typeof settings.autoTarget === 'boolean' ? { autoTarget: settings.autoTarget } : {}),
      ...(settings.speed === 0 || settings.speed === 1 || settings.speed === 2 ? { speed: settings.speed } : {}),
      ...(settings.lang === 'en' || settings.lang === 'de' ? { lang: settings.lang } : {}),
    },
  };
}

/** Persists meta progression and the in-progress run. Every storage access is guarded. */
export class SaveService {
  constructor(private readonly storage: StorageLike | null) {}

  loadMeta(): MetaState {
    try {
      const text = this.storage?.getItem(META_KEY);
      return text ? migrateMeta(JSON.parse(text)) : defaultMeta();
    } catch {
      return defaultMeta();
    }
  }

  saveMeta(meta: MetaState): void {
    try {
      this.storage?.setItem(META_KEY, JSON.stringify(meta));
    } catch {
      // Storage may be full or blocked (private mode); the game keeps running without persistence.
    }
  }

  loadRun(): RunSave | null {
    try {
      const text = this.storage?.getItem(RUN_KEY);
      return text ? parseRunSave(JSON.parse(text)) : null;
    } catch {
      return null;
    }
  }

  saveRun(run: RunSave): void {
    try {
      this.storage?.setItem(RUN_KEY, JSON.stringify(run));
    } catch {
      // See saveMeta.
    }
  }

  clearRun(): void {
    try {
      this.storage?.removeItem(RUN_KEY);
    } catch {
      // See saveMeta.
    }
  }
}

/** Returns window.localStorage when it is usable, otherwise null (blocked, private mode, SSR). */
export function browserStorage(): StorageLike | null {
  try {
    const probe = '__np_probe__';
    window.localStorage.setItem(probe, '1');
    window.localStorage.removeItem(probe);
    return window.localStorage;
  } catch {
    return null;
  }
}
