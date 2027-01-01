import { isoToLondonLocal, londonLocalToIso, londonToday } from "./time";

export type ChosenMonth = {
  /** First day of the month, and of the one after it (for dates). */
  first: string;
  after: string;
  /** The same two moments in London (for times). */
  from: string;
  to: string;
};

export type MonthView = {
  month: ChosenMonth | null;
  previous: string | null;
  next: string | null;
  /** Back to the latest records; null while they are on show. */
  latest: string | null;
};

const plus = (first: string, n: number) => {
  const [y, m] = first.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10);
};

/**
 * A list of records shows the latest ones, or those of one month (`?month=2007-07`), back to the
 * month the business started. So every record can be opened for as long as it is kept, and a page
 * never reads more than a month.
 */
export function monthView({
  month,
  since,
  path,
  keep = {},
  today = londonToday(),
}: {
  month: unknown;
  /** When the business started (`organisation.created_at`). */
  since: string;
  path: string;
  keep?: Record<string, string>;
  today?: string;
}): MonthView {
  const thisMonth = `${today.slice(0, 7)}-01`;
  const start = `${isoToLondonLocal(since).slice(0, 7)}-01`;
  const href = (first: string | null) => {
    const q = new URLSearchParams(keep);
    if (first) q.set("month", first.slice(0, 7));
    return q.size ? `${path}?${q}` : path;
  };
  const first =
    typeof month === "string" && /^20\d{2}-(0[1-9]|1[0-2])$/.test(month) ? `${month}-01` : null;
  if (!first || first > thisMonth)
    return { month: null, previous: href(thisMonth), next: null, latest: null };
  const after = plus(first, 1);
  return {
    month: {
      first,
      after,
      from: londonLocalToIso(`${first}T00:00`)!,
      to: londonLocalToIso(`${after}T00:00`)!,
    },
    previous: first > start ? href(plus(first, -1)) : null,
    next: href(first === thisMonth ? null : after),
    latest: href(null),
  };
}

const WORDS = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
/** "July 2007" */
export const monthWords = (first: string) => WORDS.format(new Date(`${first}T00:00:00Z`));
