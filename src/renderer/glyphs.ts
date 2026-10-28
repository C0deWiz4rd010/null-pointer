/** Board glyphs and field colours. Plain ASCII only, so they render identically on every OS. */

const ENEMY_GLYPHS: Record<string, string> = {
  'cron-d': '@T',
  'heap-warden': '#!',
  'gc-daemon': '%G',
  'kernel-panic': '!!',
  'proc-leak': 'o~',
  'zombie-proc': 'Z~',
  'fork-bomb': '&&',
  'ssh-agent': '>_',
  dockerd: '[]',
  ksoftirqd: '~~',
  'rcu-gp': '(R',
  'oom-killer': 'X!',
  mcelog: '^E',
  systemd: '1#',
};

export function enemyGlyph(id: string): string {
  return ENEMY_GLYPHS[id] ?? '??';
}

export const PLAYER_GLYPH = '<>';

export type FieldAddress = string;

const FIELD_BG: Record<string, number> = {
  '0x0D': 0x071e2e,
  '0x0A': 0x071e12,
  '0x80': 0x1c1a06,
  '0x00': 0x0a0a0a,
  '0xFF': 0x1c0606,
  '0x7F': 0x14080a,
};

const FIELD_ACCENT: Record<string, number> = {
  '0x0D': 0x00d4ff,
  '0x0A': 0x00ff88,
  '0x80': 0xffd700,
  '0x00': 0x888888,
  '0xFF': 0xff4422,
  '0x7F': 0xcc00aa,
};

export const DEFAULT_TILE_BG = 0x0a1622;
export const DEFAULT_TILE_BORDER = 0x1affd5;

export const fieldBgColor = (addr: FieldAddress): number => FIELD_BG[addr] ?? DEFAULT_TILE_BG;

/** Border and label colour of a field cell (they used to be two near-identical functions). */
export const fieldAccentColor = (addr: FieldAddress): number => FIELD_ACCENT[addr] ?? DEFAULT_TILE_BORDER;

/** Characters used for data-burst particles. */
export const PARTICLE_GLYPHS = ['0', '1', '#', '$', '%', '&', '*', '+', '<', '>', '/', '\\', '|', '=', '~', '^'];
