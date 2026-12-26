/** Months as the first of the month ("2026-12-01"), as the database keeps them. Pure. */

export const monthOf = (day: string) => `${day.slice(0, 7)}-01`;

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const at = y * 12 + (m - 1) + n;
  return `${String(Math.floor(at / 12)).padStart(4, "0")}-${String((at % 12) + 1).padStart(2, "0")}-01`;
}

/** Every month from the first to the last. */
export function monthsBetween(from: string, to: string): string[] {
  const list: string[] = [];
  for (let m = from; m <= to; m = addMonths(m, 1)) list.push(m);
  return list;
}

const WORDS = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
/** "December 2026" */
export const formatMonth = (month: string) => WORDS.format(new Date(`${month}T00:00:00Z`));

/** The month in the address (`?month=2026-12`), or this month. Never later than `ahead` months from now. */
export function parseMonth(value: unknown, today: string, ahead = 0): string {
  const now = monthOf(today);
  if (typeof value !== "string" || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(value)) return now;
  const month = `${value}-01`;
  return month <= addMonths(now, ahead) ? month : now;
}

/** Newest first: `ahead` months from now back to `back` months ago. */
export function monthOptions(today: string, back: number, ahead: number): string[] {
  const now = monthOf(today);
  return Array.from({ length: back + ahead + 1 }, (_, i) => addMonths(now, ahead - i));
}

export const periodWords = (from: string, to: string) => ({
  from: formatMonth(from),
  to: to === from ? null : formatMonth(to),
});
