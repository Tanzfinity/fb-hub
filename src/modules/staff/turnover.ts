/** Under this many people one person moves the rate too far, so only the count is shown. */
export const TURNOVER_MIN_PEOPLE = 5;

/**
 * Staff turnover for a period: the people whose last day was in it, divided by the average of the
 * people employed on its first and its last day, as a percentage with one decimal.
 */
export function turnover({
  start,
  end,
  leavers,
}: {
  start: number;
  end: number;
  leavers: number;
}): {
  average: number;
  rate: number | null;
} {
  const average = (start + end) / 2;
  return {
    average,
    rate: average < TURNOVER_MIN_PEOPLE ? null : Math.round((leavers / average) * 1000) / 10,
  };
}
