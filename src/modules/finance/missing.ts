import { isPayLine } from "./setup";
import { LINE_KEYS, NEVER_ASSUMED, type LineKey } from "./statement";

/** A row of public.fin_profit_and_loss() without its amount: this list never needs one. */
export type MonthRow = {
  location_id: string | null;
  area: string;
  line: string;
  status: string;
  source: string;
};
const GAPS = ["choose_source", "not_connected", "missing"] as const;
type Gap = (typeof GAPS)[number];
const RECORDS = ["events", "spa", "stock", "maintenance"] as const;
/**
 * Where the gap is closed: a Finance screen, or the part of Taventra Hub whose records have no amount yet (`pay`: hours
 * with no pay rate). `business`: a cost of the whole business, entered once and not for the property. `below`:
 * depreciation, interest or tax that nobody has answered.
 */
export type Fix =
  | "sales"
  | "costs"
  | "business"
  | "below"
  | "sources"
  | "takings"
  | "pay"
  | (typeof RECORDS)[number];
export type MissingLine = { line: LineKey; status: Gap; source: string; fix: Fix };

function fixOf(line: string, status: Gap, source: string): Fix {
  if (status !== "missing") return "sources";
  if (isPayLine(line)) return source.startsWith("clock") ? "pay" : "sources";
  const records = RECORDS.find((r) => source.startsWith(r));
  if (records) return records;
  if (!line.startsWith("sales_")) return "costs";
  return source === "not_entered" || source === "typed" ? "sales" : "takings";
}

/**
 * What stops the month from being complete, by property (null: the business itself), each line once. Hidden pay
 * is not missing, and a cost held by the business is not the property's to enter: neither is listed.
 */
export function missingByProperty(
  rows: MonthRow[],
  /** Whether the set-up says that the whole business pays this cost for the property that month. */
  heldByBusiness: (place: string, line: string) => boolean = () => false,
): Map<string | null, MissingLine[]> {
  const found = new Map<string | null, MissingLine[]>();
  for (const status of GAPS)
    for (const row of rows) {
      if (row.status !== status) continue;
      const list = found.get(row.location_id) ?? [];
      if (list.some((x) => x.line === row.line)) continue;
      const own = fixOf(row.line, status, row.source);
      const held = own === "costs" && row.location_id && heldByBusiness(row.location_id, row.line);
      const fix = held ? "business" : own;
      list.push({ line: row.line as LineKey, status, source: row.source, fix });
      found.set(row.location_id, list);
    }
  for (const [place, list] of found) {
    // Employer costs are worked out from wages: one gap, not two.
    const wages = list.some((x) => x.line === "wages");
    found.set(
      place,
      list
        .filter((x) => !(wages && x.line === "employer_costs"))
        .sort((a, b) => LINE_KEYS.indexOf(a.line) - LINE_KEYS.indexOf(b.line)),
    );
  }
  return found;
}

/** Below EBITDA, what the whole business has neither entered this month nor said it does not have. */
export const unanswered = (rows: { line: string }[]): MissingLine[] =>
  NEVER_ASSUMED.filter((line) => !rows.some((r) => r.line === line)).map((line) => ({
    line,
    status: "missing",
    source: "not_entered",
    fix: "below",
  }));

/** Days to ask about: a type of sales that is already missing for the whole month is not asked for day by day too. */
export const daysToAsk = (days: { day: string; sales: string[] }[], gaps: MissingLine[] = []) =>
  days
    .filter((d) => d.sales.some((line) => !gaps.some((g) => g.line === line)))
    .map((d) => d.day)
    .sort();
