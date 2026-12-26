import { isPayLine } from "./setup";
import { LINE_KEYS, type LineKey } from "./statement";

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
 * with no pay rate).
 */
export type Fix = "sales" | "costs" | "sources" | "takings" | "pay" | (typeof RECORDS)[number];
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
export function missingByProperty(rows: MonthRow[]): Map<string | null, MissingLine[]> {
  const found = new Map<string | null, MissingLine[]>();
  for (const status of GAPS)
    for (const row of rows) {
      if (row.status !== status) continue;
      const list = found.get(row.location_id) ?? [];
      if (list.some((x) => x.line === row.line)) continue;
      const fix = fixOf(row.line, status, row.source);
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
