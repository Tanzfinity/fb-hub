import "server-only";
import { getTranslations } from "next-intl/server";
import { reportLabels } from "@/core/report-download";
import { getCurrentProperty, type Property } from "@/core/properties";
import type { Workspace } from "@/core/tenancy";
import { formatDate, isoToLondonLocal, londonToday } from "@/core/time";
import { londonStamp, type ReportFile } from "@/lib/report-file/model";
import { resolvePeriod, type Period } from "@/modules/reporting/report";

/** What a report covers: the period and the properties (one, or all the person can use). */
export type ReportScope = {
  period: Period;
  from: string;
  to: string;
  /** "all" or a property id, as in the URL. */
  location: string;
  locations: Property[];
  properties: Property[];
  propertyLabel: string;
};

export type BuildContext = { ws: Workspace; scope: ReportScope; generatedAt: Date };

type Params = Record<string, string | string[] | undefined> | URLSearchParams;
const read = (sp: Params, k: string) =>
  sp instanceof URLSearchParams
    ? (sp.get(k) ?? undefined)
    : typeof sp[k] === "string"
      ? (sp[k] as string)
      : undefined;

/**
 * Period and property from the URL (`period`, `from`, `to`, `location`). The property must be
 * one the person can use; "all" covers every one of them. Anything else falls back to the
 * current property, so a hand-edited URL never widens access (RLS applies to every figure too).
 */
export async function resolveScope(ws: Workspace, sp: Params): Promise<ReportScope> {
  const t = await getTranslations("reportScreens.common");
  const since = isoToLondonLocal(ws.organisation.created_at).slice(0, 10);
  const { period, from, to } = resolvePeriod(
    { period: read(sp, "period"), from: read(sp, "from"), to: read(sp, "to") },
    londonToday(),
    since,
    "lastWeek",
  );
  const { current, properties } = await getCurrentProperty(ws);
  const asked = read(sp, "location");
  const chosen = properties.find((p) => p.id === asked);
  const all = asked === "all" && properties.length > 1;
  const locations = all ? properties : chosen ? [chosen] : current ? [current] : [];
  return {
    period,
    from,
    to,
    location: all ? "all" : (locations[0]?.id ?? ""),
    locations,
    properties,
    propertyLabel: all ? t("allProperties") : (locations[0]?.name ?? t("noProperty")),
  };
}

const WEEKDAY = new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: "UTC" });
const SHORT_DAY = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" });

/** "2026-12-01" → "Monday 01/12/2026". */
export function longDate(day: string): string {
  return `${WEEKDAY.format(new Date(`${day}T00:00:00Z`))} ${formatDate(day)}`;
}

/** "2026-12-01" → "Mon 01/12/2026". */
export function shortDate(day: string): string {
  return `${SHORT_DAY.format(new Date(`${day}T00:00:00Z`))} ${formatDate(day)}`;
}

/** Plural-safe count text, e.g. n(3, "late clock-in") → "3 late clock-ins". */
export const n = (count: number, one: string, many = `${one}s`) =>
  `${count.toLocaleString("en-GB")} ${count === 1 ? one : many}`;

/**
 * The parts every report shares: business, property, departments, period written out,
 * who produced it and when, the PDF's own words, and the report's explanation.
 */
export async function reportBase(
  ctx: BuildContext,
  o: {
    title: string;
    about: string;
    glossary?: [string, string][];
    /** False for reports of the current state (allergen chart, certificates). */
    usesPeriod?: boolean;
    /** False for business-wide reports (no property line). */
    usesProperty?: boolean;
  },
): Promise<Omit<ReportFile, "sections">> {
  const t = await getTranslations("reportScreens.common");
  const tc = await getTranslations("common");
  const { ws, scope } = ctx;
  const meta: [string, string][] = [];
  if (o.usesProperty !== false) meta.push([t("property"), scope.propertyLabel]);
  meta.push([t("departments"), t("allYouCanAccess")]);
  meta.push(
    o.usesPeriod === false
      ? [t("asAt"), longDate(londonToday(ctx.generatedAt))]
      : [t("period"), t("periodValue", { from: longDate(scope.from), to: longDate(scope.to) })],
  );
  meta.push([
    t("producedBy"),
    t("producedByValue", {
      // The file is passed on to other people, so never their email address.
      name: ws.user.fullName || tc("unnamedColleague"),
      at: londonStamp(ctx.generatedAt),
    }),
  ]);
  return {
    title: o.title,
    business: ws.organisation.name,
    meta,
    about: o.about,
    glossary: o.glossary,
    generatedAt: ctx.generatedAt,
    labels: await reportLabels(),
  };
}

/** One line of a measures table; `bad` shows the value in red. */
export type Measure = { label: string; value: number | string | null; bad?: boolean };

/** A two-column "Measure | Value" table with problem values in red. */
export function measureSection(
  heading: string,
  labels: { measure: string; value: string },
  items: Measure[],
): import("@/lib/report-file/model").Section {
  return {
    heading,
    columns: [{ label: labels.measure, width: 3 }, { label: labels.value }],
    rows: items.map((m) => [m.label, m.value]),
    problems: items.map((m) => (m.bad ? [0, 1] : undefined)),
  };
}
