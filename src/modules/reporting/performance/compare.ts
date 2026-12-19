/** Comparisons for the Performance summary. For every figure on it, lower is better. */

export type Direction = "better" | "worse" | "same";

const oneDecimal = (n: number) => Math.round(n * 10) / 10;

/** Labour cost as a percentage of net takings, to one decimal place; unknown without both. */
export function labourPercent(
  labourPence: number | null,
  takingsPence: number | null,
): number | null {
  if (labourPence == null || takingsPence == null || takingsPence <= 0) return null;
  return oneDecimal((labourPence / takingsPence) * 100);
}

/**
 * Change from an earlier figure: a percentage for money and counts, percentage points for labour %.
 * When the earlier figure was zero there is no percentage, only the direction.
 */
export function change(
  now: number | null,
  before: number | null,
  unit: "percent" | "points",
): { value: number | null; direction: Direction | null } {
  if (now == null || before == null) return { value: null, direction: null };
  const diff = now - before;
  const direction: Direction = diff < 0 ? "better" : diff > 0 ? "worse" : "same";
  if (unit === "points") return { value: oneDecimal(diff), direction };
  if (before === 0) return { value: diff === 0 ? 0 : null, direction };
  return { value: oneDecimal((diff / before) * 100), direction };
}
