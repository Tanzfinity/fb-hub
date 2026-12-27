import { getTranslations } from "next-intl/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/feedback";
import { formatPence } from "@/core/money";
import { formatDate } from "@/core/time";
import { TintBox } from "@/components/ui/tint-box";
import { cn } from "@/lib/utils";
import {
  change,
  foodSafetyMeasures,
  labourMeasures,
  type FoodSafetyRow,
  type LabourRow,
} from "@/modules/reporting/insights";
import { percent, type Report } from "@/modules/reporting/report";
import { TableScroll } from "@/components/ui/table-scroll";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableRowHead,
} from "@/components/ui/data-table";

type Unit = "pct" | "count" | "decimal" | "hours" | "minutes" | "money";

/** One figure of a report: this period, the one before when it is known, and a quiet note. */
export type FigureRow = {
  key: string;
  label: string;
  /** What the figure is made of: "320 of 351", "Budget 400 h". */
  note?: string | null;
  current: number | null;
  /** Left out for figures that only exist as they are now. */
  previous?: number | null;
  goodWhen?: "up" | "down" | "neutral";
  unit: Unit;
  /** Red: something was missed, late or out of range. */
  alert?: boolean;
};
export type FigureGroup = { key: string; title?: string; rows: FigureRow[] };

export type CostState =
  { kind: "shown"; pence: number } | { kind: "verify" } | { kind: "tooLong" } | { kind: "hidden" };

type T = Awaited<ReturnType<typeof getTranslations<"reports">>>;

function fmt(t: T, unit: Unit, n: number | null): string {
  if (n === null) return "—";
  if (unit === "pct") return `${n}%`;
  if (unit === "hours") return t("hours", { n });
  if (unit === "minutes") return t("minutes", { n });
  if (unit === "money") return formatPence(n);
  return String(n);
}

function fmtDelta(t: T, unit: Unit, d: number): string {
  const sign = d > 0 ? "+" : d < 0 ? "−" : "";
  const abs = Math.abs(d);
  if (unit === "pct") return t("trends.points", { n: `${sign}${abs}` });
  if (unit === "hours") return t("hours", { n: `${sign}${abs}` });
  if (unit === "money") return `${sign}${formatPence(abs)}`;
  return `${sign}${abs}`;
}

/**
 * Every figure of one part of the report, once: this period against the one before it. The one
 * table replaces the small boxes that repeated the same numbers (design 2026-12-23, section 7).
 */
export async function FiguresTable({
  title,
  groups,
  previous,
  partial,
  children,
}: {
  title: string;
  groups: FigureGroup[];
  previous: { from: string; to: string } | null;
  /** The previous period starts before the business started using Taventra Hub. */
  partial: boolean;
  /** Notes that belong to these figures. */
  children?: React.ReactNode;
}) {
  const t = await getTranslations("reports");
  const columns = previous ? 4 : 2;
  return (
    <TintBox
      heading="h2"
      title={title}
      tone="peach"
      raised
      description={
        previous
          ? `${t("trends.hint", { from: formatDate(previous.from), to: formatDate(previous.to) })}${
              partial ? ` ${t("trends.partial")}` : ""
            }`
          : t("trends.none")
      }
    >
      <TableScroll className="border-border border-t">
        <Table className={previous ? "min-w-[34rem]" : undefined}>
          <caption className="sr-only">{title}</caption>
          <TableHeader>
            <tr>
              <TableHead className="pl-5">{t("trends.measure")}</TableHead>
              <TableHead className="text-right last:pr-5">{t("trends.thisPeriod")}</TableHead>
              {previous ? (
                <>
                  <TableHead className="text-right">{t("trends.previousPeriod")}</TableHead>
                  <TableHead className="pr-5 text-right">{t("trends.change")}</TableHead>
                </>
              ) : null}
            </tr>
          </TableHeader>
          <TableBody>
            {groups.flatMap((g) => [
              g.title ? (
                <tr key={g.key}>
                  <th
                    scope="colgroup"
                    colSpan={columns}
                    className="border-border bg-surface-muted text-muted-foreground border-b px-5 py-2 text-left text-sm font-semibold"
                  >
                    {g.title}
                  </th>
                </tr>
              ) : null,
              ...g.rows.map((r) => {
                const c = change(r.current, r.previous ?? null, r.goodWhen ?? "neutral");
                return (
                  <TableRow key={`${g.key}-${r.key}`}>
                    <TableRowHead className="pl-5">
                      {r.label}
                      {r.note ? (
                        <span className="text-muted-foreground block text-sm font-normal">
                          {r.note}
                        </span>
                      ) : null}
                    </TableRowHead>
                    <TableCell
                      className={cn(
                        "text-right font-bold tabular-nums last:pr-5",
                        r.alert && "text-(--danger-text)",
                      )}
                    >
                      {fmt(t, r.unit, r.current)}
                    </TableCell>
                    {previous ? (
                      <>
                        <TableCell className="text-muted-foreground text-right tabular-nums">
                          {fmt(t, r.unit, r.previous ?? null)}
                        </TableCell>
                        <TableCell className="pr-5 text-right">
                          {c ? (
                            <Badge
                              tone={
                                c.tone === "good"
                                  ? "success"
                                  : c.tone === "bad"
                                    ? "danger"
                                    : "neutral"
                              }
                            >
                              {fmtDelta(t, r.unit, c.delta)}
                              {c.tone === "good" || c.tone === "bad" || c.tone === "same" ? (
                                <span>· {t(`trends.tone.${c.tone}`)}</span>
                              ) : null}
                            </Badge>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                      </>
                    ) : null}
                  </TableRow>
                );
              }),
            ])}
          </TableBody>
        </Table>
      </TableScroll>
      {children ? (
        <div className="border-border text-muted-foreground flex flex-col gap-2 border-t px-5 py-3 text-sm">
          {children}
        </div>
      ) : null}
    </TintBox>
  );
}

/** Rota hours against budget and clocked hours against the rota; the money side is separate. */
export async function labourFigures(
  row: LabourRow,
  before: LabourRow | null,
  cost: CostState,
): Promise<{ team: FigureRow[]; costs: FigureRow[] }> {
  const t = await getTranslations("reports");
  const m = labourMeasures(row, cost.kind === "shown" ? cost.pence : null);
  const b = before ? labourMeasures(before) : null;
  // Not theirs to see is not the same as not set.
  const limited =
    row.property_totals === false
      ? (await getTranslations("rota.departmentLimits"))("wholeProperty")
      : null;
  const team: FigureRow[] = [
    {
      key: "lp",
      label: t("labour.planned"),
      note:
        m.budgetHours !== null
          ? t("labour.ofBudget", {
              budget: m.budgetHours,
              pct: m.plannedVsBudget === null ? "—" : `${m.plannedVsBudget}%`,
            })
          : (limited ?? t("labour.noBudget")),
      unit: "hours",
      current: m.plannedHours,
      previous: b?.plannedHours,
    },
    {
      key: "lw",
      label: t("labour.worked"),
      note:
        m.workedVsPlanned !== null
          ? t("labour.ofPlanned", { pct: m.workedVsPlanned })
          : t("labour.noWorked"),
      unit: "hours",
      current: m.workedHours,
      previous: b?.workedHours,
    },
    {
      key: "open",
      label: t("labour.openShifts"),
      note: t("labour.training", { n: Math.round((row.training_minutes / 60) * 10) / 10 }),
      unit: "count",
      current: row.open_shifts,
    },
  ];
  const costs: FigureRow[] = [
    {
      key: "ls",
      label: t("labour.salesPerHour"),
      note:
        m.salesBasis === "actual"
          ? t("labour.actualSales", {
              sales: formatPence(row.actual_sales_pence ?? 0),
              days: row.actual_days ?? 0,
            })
          : row.forecast_sales_pence === null
            ? (limited ?? t("labour.noForecast"))
            : t("labour.forecastSales", {
                sales: formatPence(row.forecast_sales_pence),
                days: row.forecast_days,
              }),
      unit: "money",
      goodWhen: "up",
      current: m.salesPerHourPence,
      previous: b?.salesPerHourPence,
    },
    {
      key: "lc",
      label: t("labour.coversPerHour"),
      note:
        m.salesBasis === "actual"
          ? row.actual_covers == null
            ? null
            : t("labour.actualCovers", { n: row.actual_covers })
          : row.forecast_covers === null
            ? limited
            : t("labour.forecastCovers", { n: row.forecast_covers }),
      unit: "decimal",
      current: m.coversPerHour,
    },
  ];
  if (cost.kind === "shown")
    costs.push(
      {
        key: "cost",
        label: t("labour.cost"),
        note: t("labour.costNote"),
        unit: "money",
        current: cost.pence,
      },
      {
        key: "pct",
        label: t("labour.labourPercent"),
        note:
          m.salesBasis === "actual"
            ? t("labour.labourPercentActual")
            : t("labour.labourPercentNote"),
        unit: "pct",
        current: m.labourPercent,
      },
      {
        key: "vs",
        label: t("labour.costVsBudget"),
        note:
          row.budget_cost_pence === null
            ? (limited ?? t("labour.noBudget"))
            : t("labour.costBudget", { budget: formatPence(row.budget_cost_pence) }),
        unit: "pct",
        current: m.costVsBudget,
      },
    );
  return { team, costs };
}

/** What was recorded for food safety. Not a hygiene rating or proof of compliance. */
export async function foodSafetyFigures(
  row: FoodSafetyRow,
  before: FoodSafetyRow | null,
): Promise<FigureRow[]> {
  const t = await getTranslations("reports");
  const m = foodSafetyMeasures(row);
  const b = before ? foodSafetyMeasures(before) : null;
  return [
    {
      key: "eq",
      label: t("foodSafety.equipmentChecked"),
      note: t("ofDue", { done: row.equipment_days_logged, due: row.equipment_days }),
      unit: "pct",
      goodWhen: "up",
      current: m.loggedPercent,
      previous: b?.loggedPercent,
    },
    {
      key: "oor",
      label: t("foodSafety.outOfRange"),
      note: t("foodSafety.ofReadings", {
        n: row.readings,
        pct: m.outOfRangePercent === null ? "—" : `${m.outOfRangePercent}%`,
      }),
      unit: "count",
      goodWhen: "down",
      alert: row.out_of_range > 0,
      current: row.out_of_range,
      previous: before?.out_of_range,
    },
    {
      key: "cln",
      label: t("foodSafety.cleaning"),
      note: t("foodSafety.cleaningNote", {
        done: row.cleaning_done,
        late: row.cleaning_late,
        missed: row.cleaning_missed,
      }),
      unit: "pct",
      goodWhen: "up",
      current: m.cleaningPercent,
      previous: b?.cleaningPercent,
    },
    {
      key: "del",
      label: t("foodSafety.deliveries"),
      note: t("foodSafety.deliveryIssues", {
        rejected: row.deliveries_rejected,
        issue: row.deliveries_with_issue,
      }),
      unit: "count",
      current: row.deliveries,
    },
    {
      key: "inc",
      label: t("foodSafety.incidents"),
      note: t("issues.openNow", { n: row.incidents_open }),
      unit: "count",
      current: row.incidents,
    },
    {
      key: "act",
      label: t("foodSafety.actions"),
      note: t("foodSafety.actionsNote", {
        resolved: row.actions_resolved,
        median:
          row.actions_median_hours === null ? "—" : t("hours", { n: row.actions_median_hours }),
      }),
      unit: "count",
      current: row.actions_opened,
    },
  ];
}

export type ComparisonRow = {
  id: string;
  name: string;
  ops: Report | null;
  labour: LabourRow | null;
  foodSafety: FoodSafetyRow | null;
};

/** One line per property, so managers can see where to look first. */
export async function ComparisonCard({
  rows,
  show,
}: {
  rows: ComparisonRow[];
  show: { checklists: boolean; issues: boolean; labour: boolean; foodSafety: boolean };
}) {
  const t = await getTranslations("reports");
  const pct = (n: number | null) => (n === null ? "—" : `${n}%`);
  const cell = "text-right tabular-nums";
  const head = "text-right";
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("compare.title")}</CardTitle>
        <CardDescription>{t("compare.hint")}</CardDescription>
      </CardHeader>
      <CardContent>
        <TableScroll>
          <Table className="min-w-[40rem]">
            <caption className="sr-only">{t("compare.title")}</caption>
            <TableHeader>
              <tr>
                <TableHead>{t("compare.property")}</TableHead>
                {show.checklists ? (
                  <TableHead className={head}>{t("checklists.completed")}</TableHead>
                ) : null}
                {show.foodSafety ? (
                  <>
                    <TableHead className={head}>{t("foodSafety.equipmentChecked")}</TableHead>
                    <TableHead className={head}>{t("foodSafety.outOfRange")}</TableHead>
                    <TableHead className={head}>{t("foodSafety.cleaning")}</TableHead>
                  </>
                ) : null}
                {show.issues ? (
                  <TableHead className={head}>{t("compare.openIssues")}</TableHead>
                ) : null}
                {show.labour ? (
                  <>
                    <TableHead className={head}>{t("compare.rotaVsBudget")}</TableHead>
                    <TableHead className={head}>{t("labour.salesPerHour")}</TableHead>
                  </>
                ) : null}
              </tr>
            </TableHeader>
            <TableBody>
              {rows.map((r) => {
                const fs = r.foodSafety ? foodSafetyMeasures(r.foodSafety) : null;
                const lm = r.labour ? labourMeasures(r.labour) : null;
                return (
                  <TableRow key={r.id}>
                    <TableRowHead className="font-semibold">{r.name}</TableRowHead>
                    {show.checklists ? (
                      <TableCell className={cell}>
                        {r.ops
                          ? pct(percent(r.ops.checklists.completed, r.ops.checklists.due))
                          : "—"}
                      </TableCell>
                    ) : null}
                    {show.foodSafety ? (
                      <>
                        <TableCell className={cell}>{pct(fs?.loggedPercent ?? null)}</TableCell>
                        <TableCell className={cell}>{r.foodSafety?.out_of_range ?? "—"}</TableCell>
                        <TableCell className={cell}>{pct(fs?.cleaningPercent ?? null)}</TableCell>
                      </>
                    ) : null}
                    {show.issues ? (
                      <TableCell className={cell}>{r.ops ? r.ops.issues.open_now : "—"}</TableCell>
                    ) : null}
                    {show.labour ? (
                      <>
                        <TableCell className={cell}>
                          {lm
                            ? lm.plannedVsBudget === null
                              ? t("hours", { n: lm.plannedHours })
                              : `${t("hours", { n: lm.plannedHours })} · ${lm.plannedVsBudget}%`
                            : "—"}
                        </TableCell>
                        <TableCell className={cell}>
                          {lm?.salesPerHourPence == null ? "—" : formatPence(lm.salesPerHourPence)}
                        </TableCell>
                      </>
                    ) : null}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableScroll>
      </CardContent>
    </Card>
  );
}
