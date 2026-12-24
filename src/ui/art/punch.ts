/** Punch card code (Hollerith, IBM 029): the rows that are punched for a character, 12 and 11 being the two on top. */
const ROWS = [12, 11, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const SPECIAL: Record<string, number[]> = { '_': [0, 5, 8], '-': [11], '.': [12, 3, 8], '/': [0, 1], '+': [12, 6, 8], ' ': [] };

export function punches(char: string): number[] {
  const c = char.toUpperCase();
  if (c >= '0' && c <= '9') return [Number(c)];
  if (c >= 'A' && c <= 'I') return [12, c.charCodeAt(0) - 64];
  if (c >= 'J' && c <= 'R') return [11, c.charCodeAt(0) - 73];
  if (c >= 'S' && c <= 'Z') return [0, c.charCodeAt(0) - 81];
  return SPECIAL[c] ?? [];
}

export const PUNCH_COLUMNS = 18;
const [COLUMN, ROW] = [9, 3];
export const PUNCH_VIEW = `0 0 ${PUNCH_COLUMNS * COLUMN} ${ROWS.length * ROW}`;

/** The holes for a text as one SVG path inside `PUNCH_VIEW`. */
export function punchPath(text: string): string {
  return [...text.slice(0, PUNCH_COLUMNS)].flatMap((char, x) =>
    punches(char).map((row) => `M${x * COLUMN + 1} ${ROWS.indexOf(row) * ROW + 0.3}h6v2.4h-6z`)).join('');
}
