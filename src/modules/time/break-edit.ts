/** The break stepper moves in 5-minute steps. */
export const BREAK_STEP = 5;
const MAX_BREAK = 600;

/**
 * A manager changing the break on a timesheet line. Cutting a break pays more
 * time, so it needs a note; taking the break away entirely on a long enough
 * span is flagged (over 6 h, or over 4½ h for an under-18).
 */
export function breakEdit(input: {
  current: number;
  next: number;
  spanMinutes: number;
  young: boolean;
}): { needsNote: boolean; noBreakWarning: boolean; next: number } {
  const next = Math.min(MAX_BREAK, Math.max(0, Math.round(input.next)));
  return {
    next,
    needsNote: next < input.current,
    noBreakWarning: next === 0 && input.spanMinutes > (input.young ? 270 : 360),
  };
}
