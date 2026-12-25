/** Burn deals its strength at the start of a turn and then halves, rounded down. */
export const cooledBurn = (value: number): number => Math.floor(value / 2);

/** How many more times a burn of this strength deals damage. */
export function burnTicks(value: number): number {
  let ticks = 0;
  for (let left = value; left > 0; left = cooledBurn(left)) ticks += 1;
  return ticks;
}

/** Everything a burn of this strength still deals if nobody adds to it. */
export function burnTotal(value: number): number {
  let total = 0;
  for (let left = value; left > 0; left = cooledBurn(left)) total += left;
  return total;
}
