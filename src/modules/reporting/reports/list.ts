import "server-only";
import { getTranslations } from "next-intl/server";
import { listFormerPeople, listPeople } from "@/core/people";
import { addDays, isoToLondonLocal, londonLocalToIso, londonToday } from "@/core/time";
import type { Cell, Column, Figure, Finding, ReportFile, Section } from "@/lib/report-file/model";
import { reportBase, shortDate, type BuildContext } from "./context";
import { TOO_MANY_ROWS } from "@/lib/supabase/fetch-all";
import { ReportTooLong } from "./covers";

/** One table row; `bad` lists the columns (before the property column is added) shown in red. */
export type ListRow = { locationId: string | null; cells: Cell[]; bad?: number[] };

export type ListTable = {
  heading: string;
  columns: Column[];
  rows: ListRow[];
  empty: string;
  total?: Cell[];
  totalBad?: number[];
};

/**
 * Adds the property column (after the first) when the report covers more than one property,
 * and turns `bad` columns into red cells; the first cell of a problem row is red too, so the
 * row stands out when scanning down the left edge.
 */
export function tableSection(ctx: BuildContext, table: ListTable, propertyLabel: string): Section {
  const many = ctx.scope.locations.length > 1;
  const place = new Map(ctx.scope.properties.map((p) => [p.id, p.name]));
  const shift = (cols: number[]) => cols.map((c) => (many && c >= 1 ? c + 1 : c));
  const withPlace = (cells: Cell[], placeCell: Cell): Cell[] =>
    many ? [cells[0] ?? null, placeCell, ...cells.slice(1)] : cells;
  return {
    heading: table.heading,
    columns: many
      ? [table.columns[0]!, { label: propertyLabel, width: 2 }, ...table.columns.slice(1)]
      : table.columns,
    rows: table.rows.map((r) =>
      withPlace(r.cells, r.locationId ? (place.get(r.locationId) ?? "") : ""),
    ),
    problems: table.rows.map((r) =>
      r.bad?.length ? [...new Set([0, ...shift(r.bad)])].sort((a, b) => a - b) : undefined,
    ),
    total: table.total ? withPlace(table.total, "") : undefined,
    totalProblems: table.totalBad?.length ? shift(table.totalBad) : undefined,
    empty: table.empty,
  };
}

/** A report made of one or more tables, with the shared heading, findings and figures. */
export async function listReport(
  ctx: BuildContext,
  o: {
    title: string;
    about: string;
    glossary?: [string, string][];
    findings: Finding[];
    figures: Figure[];
    tables: ListTable[];
    problemCount: number;
    usesProperty?: boolean;
    footnote?: string;
  },
): Promise<ReportFile> {
  const c = await getTranslations("reportScreens.common");
  return {
    ...(await reportBase(ctx, {
      title: o.title,
      about: o.about,
      glossary: o.glossary,
      usesProperty: o.usesProperty,
    })),
    findings: o.findings,
    figures: o.figures,
    sections: o.tables.map((tb) => tableSection(ctx, tb, c("property"))),
    problemCount: o.problemCount,
    footnote: o.footnote,
  };
}

/** The period as instants: from 00:00 on the first day to 00:00 after the last (London). */
export function periodIso(ctx: BuildContext): { start: string; end: string } {
  return {
    start: londonLocalToIso(`${ctx.scope.from}T00:00`)!,
    end: londonLocalToIso(`${addDays(ctx.scope.to, 1)}T00:00`)!,
  };
}

/** Property ids the report covers. */
export const locationIds = (ctx: BuildContext) => ctx.scope.locations.map((l) => l.id);

/** Today in London when the report was produced. */
export const reportToday = (ctx: BuildContext) => londonToday(ctx.generatedAt);

/**
 * User id → display name for everyone in the business, people who have left included. `did` is for
 * something that somebody certainly did: without an id that person was erased since.
 */
export async function nameLookup(
  ctx: BuildContext,
): Promise<(id: string | null, did?: boolean) => string> {
  const [people, former, t] = await Promise.all([
    listPeople(ctx.ws),
    listFormerPeople(ctx.ws),
    getTranslations("common"),
  ]);
  const erased = t("formerColleague");
  const map = new Map([...former, ...people].map((p) => [p.userId, p.name]));
  return (id, did = false) => (id ? (map.get(id) ?? erased) : did ? erased : "");
}

/** "Mon 01/12/2026 14:05" from an instant, in London time. */
export function stamp(iso: string | null | undefined): string {
  if (!iso) return "";
  const local = isoToLondonLocal(iso);
  return `${shortDate(local.slice(0, 10))} ${local.slice(11, 16)}`;
}

/** "Mon 01/12/2026" from a date or an instant. */
export function day(value: string | null | undefined): string {
  if (!value) return "";
  return shortDate(value.length === 10 ? value : isoToLondonLocal(value).slice(0, 10));
}

/** Throws a short error naming the report when any query failed (the page shows its error). */
export function check(name: string, ...results: { error: unknown }[]) {
  if (results.some((r) => (r.error as { code?: string } | null)?.code === TOO_MANY_ROWS))
    throw new ReportTooLong();
  if (results.some((r) => r.error)) throw new Error(`${name} report failed`);
}
