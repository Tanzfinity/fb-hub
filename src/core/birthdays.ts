import { addDays } from "@/core/time";

/**
 * Birthdays people chose to share (day and month only), in the next `days`
 * days from `today` (YYYY-MM-DD), soonest first. 29 February is shown on
 * 28 February in other years.
 */
export function upcomingBirthdays<B extends { birth_day: number; birth_month: number }>(
  rows: B[],
  today: string,
  days: number,
): (B & { on: string })[] {
  const end = addDays(today, days);
  const year = Number(today.slice(0, 4));
  const leap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const dateIn = (y: number, b: B) => {
    const day = b.birth_month === 2 && b.birth_day === 29 && !leap(y) ? 28 : b.birth_day;
    return `${y}-${String(b.birth_month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  };
  return rows
    .map((b) => {
      const thisYear = dateIn(year, b);
      return { ...b, on: thisYear >= today ? thisYear : dateIn(year + 1, b) };
    })
    .filter((b) => b.on <= end)
    .sort((a, b) => a.on.localeCompare(b.on));
}

/**
 * Birthdays of people the caller can name (from their team list), with the name. Anyone not
 * in it (no longer active, or at a property the caller cannot see) is left out rather than
 * shown as a date with no name.
 */
export function withNames<B extends { membership_id: string }>(
  rows: B[],
  names: Map<string, string>,
): (B & { name: string })[] {
  return rows.flatMap((b) => {
    const name = names.get(b.membership_id);
    return name ? [{ ...b, name }] : [];
  });
}
