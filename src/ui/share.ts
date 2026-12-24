/** Shareable challenge links: `?seed=...&module=...&asc=...`. Pure helpers; the app decides what to trust. */

export interface ShareParams {
  seed: string;
  module?: string;
  ascension?: number;
  /** Rules version of the sender; left out for version 1. */
  rules?: number;
}

const MAX_SEED_LENGTH = 40;
/** Seeds are plain text; anything exotic (markup, control characters) is rejected rather than "cleaned". */
const SEED_PATTERN = /^[\w\-.:@ ]+$/;
const MODULE_PATTERN = /^[a-z0-9_-]{1,24}$/i;

export function isValidSeed(seed: string): boolean {
  return seed.length > 0 && seed.length <= MAX_SEED_LENGTH && SEED_PATTERN.test(seed);
}

/** Builds a link to `base` (an absolute or relative URL without query) that starts a run with this seed. */
export function buildShareUrl(base: string, params: ShareParams): string {
  const query = new URLSearchParams();
  query.set('seed', params.seed);
  if (params.module) query.set('module', params.module);
  if (params.ascension !== undefined && params.ascension > 0) query.set('asc', String(params.ascension));
  if (params.rules !== undefined && params.rules > 1) query.set('rv', String(params.rules));
  return `${base}?${query.toString()}`;
}

/** Extracts a challenge from a query string. Returns null when there is none or it is invalid. */
export function parseShareParams(search: string): ShareParams | null {
  const query = new URLSearchParams(search);
  const seed = (query.get('seed') ?? '').trim();
  if (!isValidSeed(seed)) return null;

  const result: ShareParams = { seed };
  const module = query.get('module');
  if (module && MODULE_PATTERN.test(module)) result.module = module.toLowerCase();
  const asc = Number(query.get('asc'));
  if (Number.isInteger(asc) && asc > 0 && asc <= 5) result.ascension = asc;
  const rules = Number(query.get('rv'));
  if (Number.isInteger(rules) && rules > 1 && rules < 1000) result.rules = rules;
  return result;
}
