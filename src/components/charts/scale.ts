/** Axis helpers for the dashboard charts. Pure. */

/** The smallest 1, 2, 2.5 or 5 × 10ⁿ at or above `max` (1 for nothing). */
export function niceMax(max: number): number {
  if (!(max > 0)) return 1;
  const power = 10 ** Math.floor(Math.log10(max));
  for (const step of [1, 2, 2.5, 5, 10]) {
    const value = step * power;
    if (value >= max - 1e-9) return Number(value.toPrecision(12));
  }
  return 10 * power;
}

/** `count` equal steps from 0 to `max`, both included. */
export function ticks(max: number, count = 4): number[] {
  return Array.from({ length: count + 1 }, (_, i) => Number(((max * i) / count).toPrecision(12)));
}

/** Gridlines for a percentage axis. */
export const percentTicks = [0, 25, 50, 75, 100];

/**
 * Axis for a count (covers, rooms): a nice top of at least 5 with whole-number steps
 * (five steps for 2.5 and 5 × 10ⁿ, four otherwise).
 */
export function chartScale(dataMax: number): { max: number; ticks: number[] } {
  const max = niceMax(Math.max(dataMax, 4));
  const lead = max / 10 ** Math.floor(Math.log10(max));
  return { max, ticks: ticks(max, lead === 2.5 || lead === 5 ? 5 : 4) };
}
