import type { FieldAddress } from '../cards/types';
import type { HexPos } from '../grid/HexGrid';

export interface FieldCellDef {
  address: FieldAddress;
  pos: HexPos;
  description: string;
}

/** The special hexes and walls a fight starts with. All boards have the same 19 hexes. */
export interface Board {
  id: string;
  zones: readonly FieldCellDef[];
  walls: readonly HexPos[];
}

export const FIELD_TEXT: Record<FieldAddress, string> = {
  '0x0D': 'CR :: on entry push all enemies 1 hex, restore 2 HP',
  '0x0A': 'LF :: on entry advance 1 extra step, gain 1 CPU',
  '0x80': 'HIGH BIT :: while occupied costs×2 and effects×2; a card with nothing to double costs the same as ever',
  '0x00': 'NULL PTR :: first card played here each round fizzles, its CPU is refunded; an enemy shoved in loses all CPU',
  '0xFF': 'OVERFLOW :: +50% damage dealt and taken, 4 damage on leaving or at the end of the turn',
  '0x7F': 'DEL :: first card played here each combat is permanently deleted, services are spared',
};

export const fieldAt = (address: FieldAddress, pos: HexPos): FieldCellDef => ({ address, pos: { ...pos }, description: FIELD_TEXT[address] });

type Spot = readonly [q: number, r: number];

function board(id: string, fields: ReadonlyArray<readonly [FieldAddress, number, number]>, walls: readonly Spot[] = []): Board {
  return {
    id,
    zones: fields.map(([address, q, r]) => fieldAt(address, { q, r })),
    walls: walls.map(([q, r]) => ({ q, r })),
  };
}

/** The player always starts at 0,2 at the bottom; that hex stays free. The first board opens every run. */
export const BOARDS: readonly Board[] = [
  board('page-zero', [['0x0D', -1, 0], ['0x0A', 1, 0], ['0x80', 0, -1], ['0x00', 0, 0], ['0xFF', 1, -1], ['0x7F', -1, 1]]),
  board('guard-page', [['0xFF', 0, 0], ['0x0A', -2, 1], ['0x0D', 2, -1], ['0x00', 0, -1]], [[-1, 1], [1, 0]]),
  board('cache-line', [['0x0A', -2, 0], ['0xFF', 2, 0], ['0x80', 0, -1]], [[-1, 0], [0, 0], [1, 0]]),
  board('ring-buffer', [['0x0D', -1, 1], ['0x0A', 1, 0], ['0x80', 0, -1], ['0x00', 1, -1], ['0x7F', -1, 0]], [[0, 0]]),
  board('heap-holes', [['0x00', -1, 0], ['0x00', 1, -1], ['0x00', 0, 1], ['0x0D', 0, 0]], [[-1, -1], [2, -1]]),
  board('overflow-alley', [['0xFF', 0, 0], ['0xFF', -1, 1], ['0x0A', 1, -1], ['0x0D', -2, 0]], [[-1, 0], [1, 0]]),
  board('swap-space', [['0x7F', -2, 2], ['0x0A', 2, -1], ['0x0D', 0, 0]], [[0, 1], [0, -1]]),
  board('null-island', [['0x00', 0, 0], ['0x80', -1, 1], ['0x80', 1, -1], ['0xFF', 0, -1], ['0x0A', -1, 0]]),
];

/** Unknown ids (older saves) fall back to the first board. */
export const boardById = (id?: string): Board => BOARDS.find((b) => b.id === id) ?? BOARDS[0];
