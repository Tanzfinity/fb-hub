/**
 * Periods for the Performance summary: ISO weeks (Monday to Sunday), calendar months and calendar
 * years, as calendar dates (YYYY-MM-DD). The default is the last complete period; "so far" is the
 * current period up to yesterday, compared with the same number of days in the earlier periods.
 */

export type PeriodKind = "week" | "month" | "year";

export type Period = {
  kind: PeriodKind;
  from: string;
  to: string;
  soFar: boolean;
  /** ISO week number and ISO year (weeks only; for months and years, 0 and the calendar year). */
  isoWeek: number;
  isoYear: number;
};

const DAY = 86_400_000;
const parse = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};
const fmt = (t: number) => new Date(t).toISOString().slice(0, 10);
const addDays = (s: string, n: number) => fmt(parse(s) + n * DAY);
const days = (from: string, to: string) => Math.round((parse(to) - parse(from)) / DAY);
const valid = (s: string | undefined): s is string =>
  !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && fmt(parse(s)) === s;

function isoDay(s: string) {
  return ((new Date(parse(s)).getUTCDay() + 6) % 7) + 1; // Monday 1 … Sunday 7
}

/** Monday of ISO week 1 of an ISO year (the week with 4 January). */
function isoWeekOne(year: number) {
  const jan4 = `${year}-01-04`;
  return addDays(jan4, 1 - isoDay(jan4));
}

function isoWeekOf(monday: string) {
  let year = Number(monday.slice(0, 4));
  if (monday >= isoWeekOne(year + 1)) year += 1;
  else if (monday < isoWeekOne(year)) year -= 1;
  return { isoYear: year, isoWeek: days(isoWeekOne(year), monday) / 7 + 1 };
}

function startOf(kind: PeriodKind, s: string) {
  if (kind === "week") return addDays(s, 1 - isoDay(s));
  if (kind === "month") return `${s.slice(0, 7)}-01`;
  return `${s.slice(0, 4)}-01-01`;
}

function shiftStart(kind: PeriodKind, start: string, n: number) {
  if (kind === "week") return addDays(start, 7 * n);
  const y = Number(start.slice(0, 4));
  if (kind === "year") return `${y + n}-01-01`;
  const m = y * 12 + Number(start.slice(5, 7)) - 1 + n;
  return `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, "0")}-01`;
}

function full(kind: PeriodKind, start: string): Period {
  const to = addDays(shiftStart(kind, start, 1), -1);
  const week =
    kind === "week" ? isoWeekOf(start) : { isoWeek: 0, isoYear: Number(start.slice(0, 4)) };
  return { kind, from: start, to, soFar: false, ...week };
}

/** The same length as `length` days from `start`, never past the end of that period. */
function clipped(kind: PeriodKind, start: string, length: number, soFar: boolean): Period {
  const p = full(kind, start);
  const to = addDays(start, length);
  return { ...p, to: to < p.to ? to : p.to, soFar };
}

/** The same period a year earlier: the ISO week with the same number (or the last week), or the same month. */
function sameLastYear(p: Period): string {
  if (p.kind === "month") return shiftStart("month", p.from, -12);
  const one = isoWeekOne(p.isoYear - 1);
  const weeks = days(one, isoWeekOne(p.isoYear)) / 7;
  return addDays(one, 7 * (Math.min(p.isoWeek, weeks) - 1));
}

export function resolvePerformancePeriod(input: {
  kind?: string;
  start?: string;
  soFar?: boolean;
  today: string;
}): { current: Period; previous: Period; lastYear: Period | null; canGoForward: boolean } {
  const kind: PeriodKind = input.kind === "month" || input.kind === "year" ? input.kind : "week";
  const thisStart = startOf(kind, input.today);
  const lastComplete = shiftStart(kind, thisStart, -1);
  const yesterday = addDays(input.today, -1);

  if (input.soFar && yesterday >= thisStart) {
    const length = days(thisStart, yesterday);
    const current = clipped(kind, thisStart, length, true);
    const previous = clipped(kind, shiftStart(kind, thisStart, -1), length, true);
    const lastYear = kind === "year" ? null : clipped(kind, sameLastYear(current), length, true);
    return { current, previous, lastYear, canGoForward: false };
  }

  let start = valid(input.start) ? startOf(kind, input.start) : lastComplete;
  if (start > lastComplete) start = lastComplete;
  const current = full(kind, start);
  const previous = full(kind, shiftStart(kind, start, -1));
  const lastYear = kind === "year" ? null : full(kind, sameLastYear(current));
  return { current, previous, lastYear, canGoForward: start < lastComplete };
}

/** The start date of the period before (-1) or after (1) this one. */
export function stepPeriod(p: Period, dir: -1 | 1): string {
  return shiftStart(p.kind, p.from, dir);
}
