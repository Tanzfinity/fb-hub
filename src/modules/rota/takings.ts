// Takings: a day's sales per site from public.sales_daily(). Connected systems
// (tills, hotel systems) win over typed figures; typing is the fallback. Pure
// helpers, so the labelling and parsing rules are tested on their own.

export const STREAMS = ["food_drink", "rooms", "events", "spa", "other"] as const;
export type Stream = (typeof STREAMS)[number];

/** One row of public.sales_daily(). */
export type SalesDay = {
  location_id: string;
  day: string;
  stream: string;
  net_pence: number;
  covers: number | null;
  transactions: number | null;
  sources: string[];
  typed_ignored: boolean;
};

export type SourceLabel =
  | { kind: "typed" }
  | { kind: "practice"; providers: string[] }
  | { kind: "system"; providers: string[] };

/** Where a figure came from. Test providers (mock_*) are always "practice data". */
export function sourceLabel(sources: string[]): SourceLabel {
  const systems = [...new Set(sources.filter((s) => s !== "manual"))].sort();
  if (!systems.length) return { kind: "typed" };
  const real = systems.filter((s) => !s.startsWith("mock_"));
  return real.length
    ? { kind: "system", providers: real }
    : { kind: "practice", providers: systems };
}

/**
 * Pounds typed in a box to pence. null: the box is empty. undefined: not a valid
 * amount. Zero is allowed (a closed day). At most £1,000,000,000.
 */
export function parsePounds(raw: string | null): number | null | undefined {
  if (raw === null) return null;
  const clean = raw.replace(/[£,\s]/g, "");
  if (clean === "") return null;
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return undefined;
  const [whole, frac = ""] = clean.split(".");
  const pence = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  return Number.isSafeInteger(pence) && pence <= 100_000_000_000 ? pence : undefined;
}

/** One site's figures: day → stream → row. */
export function byDay(rows: SalesDay[], locationId: string): Map<string, Map<string, SalesDay>> {
  const out = new Map<string, Map<string, SalesDay>>();
  for (const r of rows) {
    if (r.location_id !== locationId) continue;
    const day = out.get(r.day) ?? new Map<string, SalesDay>();
    day.set(r.stream, r);
    out.set(r.day, day);
  }
  return out;
}

/** Food and drink always, then any other stream this site has figures for. */
export function streamsToShow(rows: SalesDay[], locationId: string): Stream[] {
  const seen = new Set(rows.filter((r) => r.location_id === locationId).map((r) => r.stream));
  return STREAMS.filter((s) => s === "food_drink" || seen.has(s));
}
