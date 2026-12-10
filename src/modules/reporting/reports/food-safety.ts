import "server-only";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import type { Cell, Finding, ReportFile } from "@/lib/report-file/model";
import { sumFoodSafety, type FoodSafetyRow } from "@/modules/reporting/insights";
import { reportBase, type BuildContext } from "./context";

/**
 * Food safety summary by property. Red: readings out of range, equipment days with no
 * reading, cleaning late or missed, deliveries rejected or with an issue, incidents open.
 */
export async function buildFoodSafety(ctx: BuildContext): Promise<ReportFile> {
  const t = await getTranslations("reportScreens.foodSafety");
  const { ws, scope } = ctx;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("report_food_safety", {
    p_org: ws.organisation.id,
    p_from: scope.from,
    p_to: scope.to,
    p_location: scope.location === "all" ? null : (scope.locations[0]?.id ?? null),
  });
  if (error) throw new Error("report_food_safety failed");
  const ids = new Set(scope.locations.map((l) => l.id));
  const rows = ((data ?? []) as FoodSafetyRow[]).filter((r) => ids.has(r.location_id));
  const s = sumFoodSafety(rows);
  const unlogged = (r: FoodSafetyRow) => Math.max(0, r.equipment_days - r.equipment_days_logged);
  // Columns: 0 property, 1 readings, 2 out of range, 3 days without a reading, 4 cleaning due,
  // 5 on time, 6 late, 7 missed, 8 deliveries, 9 rejected, 10 with an issue, 11 incidents, 12 open
  const BAD = [2, 3, 6, 7, 9, 10, 12];
  const line = (r: FoodSafetyRow, name: string): Cell[] => [
    name,
    r.readings,
    r.out_of_range,
    unlogged(r),
    r.cleaning_due,
    r.cleaning_done,
    r.cleaning_late,
    r.cleaning_missed,
    r.deliveries,
    r.deliveries_rejected,
    r.deliveries_with_issue,
    r.incidents,
    r.incidents_open,
  ];
  const red = (cells: Cell[]) => {
    const cols = BAD.filter((j) => Number(cells[j]) > 0);
    return cols.length ? [0, ...cols] : undefined;
  };
  const body = rows.map((r) => line(r, r.name));
  const total = line(s, t("total"));
  const problems =
    s.out_of_range +
    unlogged(s) +
    s.cleaning_late +
    s.cleaning_missed +
    s.deliveries_rejected +
    s.deliveries_with_issue +
    s.incidents_open;
  const findings: Finding[] = [
    {
      text: t("findReadings", { readings: s.readings, out: s.out_of_range }),
      problem: s.out_of_range > 0,
    },
    {
      text: t("findCleaning", {
        done: s.cleaning_done,
        due: s.cleaning_due,
        missed: s.cleaning_missed,
        late: s.cleaning_late,
      }),
      problem: s.cleaning_missed + s.cleaning_late > 0,
    },
    {
      text: t("findDeliveries", { count: s.deliveries, rejected: s.deliveries_rejected }),
      problem: s.deliveries_rejected + s.deliveries_with_issue > 0,
    },
  ];
  if (s.incidents_open)
    findings.push({ text: t("findIncidents", { count: s.incidents_open }), problem: true });
  if (unlogged(s))
    findings.push({ text: t("findUnlogged", { count: unlogged(s) }), problem: true });
  const cols = t.raw("cols") as string[];
  return {
    ...(await reportBase(ctx, {
      title: t("title"),
      about: t("about"),
      glossary: [
        [t("g.rangeTerm"), t("g.range")],
        [t("g.unloggedTerm"), t("g.unlogged")],
        [t("g.cleaningTerm"), t("g.cleaning")],
        [t("g.deliveryTerm"), t("g.delivery")],
        [t("g.disclaimerTerm"), t("g.disclaimer")],
      ],
    })),
    findings,
    figures: [
      { label: t("fig.readings"), value: String(s.readings) },
      { label: t("fig.outOfRange"), value: String(s.out_of_range), problem: s.out_of_range > 0 },
      {
        label: t("fig.cleaningMissed"),
        value: String(s.cleaning_missed),
        problem: s.cleaning_missed > 0,
      },
      {
        label: t("fig.rejected"),
        value: String(s.deliveries_rejected),
        problem: s.deliveries_rejected > 0,
      },
    ],
    sections: [
      {
        heading: t("tableHeading"),
        columns: cols.map((label, i) => ({
          label,
          kind: i === 0 ? undefined : "number",
          width: i === 0 ? 2 : undefined,
        })),
        rows: body,
        problems: body.map(red),
        total,
        totalProblems: (red(total) ?? []).filter((j) => j > 0),
        empty: t("empty"),
      },
    ],
    problemCount: problems,
  };
}
