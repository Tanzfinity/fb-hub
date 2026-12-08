/** Small en-GB formatters for the overview. Pure. */

const WEEKDAY_SHORT = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" });
const WEEKDAY_LONG = new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: "UTC" });
const MONTH_YEAR = new Intl.DateTimeFormat("en-GB", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

const noon = (day: string) => new Date(`${day}T12:00:00Z`);

/** "Mon" … "Sun" for a YYYY-MM-DD date, or the word for today. */
export function dayLabel(day: string, today: string, todayWord: string): string {
  return day === today ? todayWord : WEEKDAY_SHORT.format(noon(day));
}

/** "Sunday 06/12/2026". */
export function longDate(day: string): string {
  const [y, m, d] = day.split("-");
  return `${WEEKDAY_LONG.format(noon(day))} ${d}/${m}/${y}`;
}

/** "December 2026" for YYYY-MM. */
export function monthTitle(month: string): string {
  return MONTH_YEAR.format(noon(`${month}-01`));
}

/** Two-letter weekday headings, Monday first ("MO" … "SU"). */
export const WEEKDAY_HEADS = [
  "2026-11-30",
  "2026-12-01",
  "2026-12-02",
  "2026-12-03",
  "2026-12-04",
  "2026-12-05",
  "2026-12-06",
].map((d) => ({
  short: WEEKDAY_SHORT.format(noon(d)).slice(0, 2).toUpperCase(),
  long: WEEKDAY_LONG.format(noon(d)),
}));

/** A calendar month the overview accepts: YYYY-MM between 2000 and 2100. */
export function isMonth(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  return year >= 2000 && year <= 2100;
}

/** A valid YYYY-MM from the query string, otherwise this month. */
export function parseMonth(value: unknown, today: string): string {
  return isMonth(value) ? value : today.slice(0, 7);
}

/** The month before or after YYYY-MM. */
export function shiftMonth(month: string, by: -1 | 1): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return d.toISOString().slice(0, 7);
}

/** The id of the Overview's calendar card, which Today's Plan links to ("View calendar"). */
export const CALENDAR_ANCHOR = "overview-calendar";
