/** Columns of the "Plans" table in the HACCP and suppliers report (before the property column). */
export const PLAN_COLUMNS = {
  version: 0,
  published: 1,
  reviewDue: 2,
  ccps: 3,
  problems: 4,
} as const;

/**
 * Red columns for one property's plan row: no published plan, a review date that has passed,
 * or monitoring problems in the period.
 */
export function planRowProblems(
  row: { versionNo: number | null; reviewDue: string | null; problems: number },
  today: string,
): number[] {
  const red: number[] = [];
  if (row.versionNo === null) red.push(PLAN_COLUMNS.version);
  if (row.reviewDue !== null && row.reviewDue < today) red.push(PLAN_COLUMNS.reviewDue);
  if (row.problems > 0) red.push(PLAN_COLUMNS.problems);
  return red;
}
