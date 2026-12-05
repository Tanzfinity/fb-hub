import { getTranslations } from "next-intl/server";
import { ArrowDown, ArrowUp, Minus } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { formatPence } from "@/core/money";
import { formatDate } from "@/core/time";
import {
  change,
  foodSafetyMeasures,
  labourMeasures,
  type FoodSafetyRow,
  type LabourRow,
} from "@/modules/reporting/insights";
import { percent, type Report } from "@/modules/reporting/report";
import { Stat } from "./stat";
import { TableScroll } from "@/components/ui/table-scroll";

type Unit = "pct" | "count" | "hours" | "money";

export type TrendRow = {
  key: string;
  label: string;
  current: number | null;
  previous: number | null;
  goodWhen: "up" | "down" | "neutral";
  unit: Unit;
};

type T = Awaited<ReturnType<typeof getTranslations<"reports">>>;

function fmt(t: T, unit: Unit, n: number | null): string {
  if (n === null) return "—";
  if (unit === "pct") return `${n}%`;
  if (unit === "hours") return t("hours", { n });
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

/** This period against the one before it, one row per measure. */
export async function TrendsCard({
  rows,
  previous,
  partial,
}: {
  rows: TrendRow[];
  previous: { from: string; to: string } | null;
  /** The previous period starts before the business started using Taventra Hub. */
  partial: boolean;
}) {
  const t = await getTranslations("reports");
  return (
    <Card className="lg:col-span-2">
      <CardHeader>
        <CardTitle>{t("trends.title")}</CardTitle>
        <CardDescription>
          {previous
            ? t("trends.hint", { from: formatDate(previous.from), to: formatDate(previous.to) })
            : t("trends.none")}
        </CardDescription>
      </CardHeader>
      {previous ? (
        <CardContent className="flex flex-col gap-3">
          {partial ? <p className="text-muted-foreground text-xs">{t("trends.partial")}</p> : null}
          <TableScroll>
            <table className="w-full min-w-[32rem] text-sm">
              <caption className="sr-only">{t("trends.title")}</caption>
              <thead>
                <tr className="text-muted-foreground text-left text-xs">
                  <th scope="col" className="py-2 font-medium">
                    {t("trends.measure")}
                  </th>
                  <th scope="col" className="py-2 text-right font-medium">
                    {t("trends.thisPeriod")}
                  </th>
                  <th scope="col" className="py-2 text-right font-medium">
                    {t("trends.previousPeriod")}
                  </th>
                  <th scope="col" className="py-2 text-right font-medium">
                    {t("trends.change")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const c = change(r.current, r.previous, r.goodWhen);
                  const Icon = !c || c.delta === 0 ? Minus : c.delta > 0 ? ArrowUp : ArrowDown;
                  const tone =
                    c?.tone === "good" ? "success" : c?.tone === "bad" ? "danger" : "neutral";
                  return (
                    <tr key={r.key} className="border-border border-t">
                      <th scope="row" className="py-2 pr-3 text-left font-normal">
                        {r.label}
                      </th>
                      <td className="py-2 text-right font-semibold tabular-nums">
                        {fmt(t, r.unit, r.current)}
                      </td>
                      <td className="text-muted-foreground py-2 text-right tabular-nums">
                        {fmt(t, r.unit, r.previous)}
                      </td>
                      <td className="py-2 text-right">
                        {c ? (
                          <Badge tone={tone}>
                            <Icon aria-hidden />
                            {fmtDelta(t, r.unit, c.delta)}
                            {c.tone === "good" || c.tone === "bad" || c.tone === "same" ? (
                              <span>· {t(`trends.tone.${c.tone}`)}</span>
                            ) : null}
                          </Badge>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableScroll>
        </CardContent>
      ) : null}
    </Card>
  );
}

export type CostState =
  { kind: "shown"; pence: number } | { kind: "verify" } | { kind: "tooLong" } | { kind: "hidden" };

/** Rota hours against budget, clocked hours against the rota, and labour against forecast sales. */
export async function LabourCard({ row, cost }: { row: LabourRow; cost: CostState }) {
  const t = await getTranslations("reports");
  const m = labourMeasures(row, cost.kind === "shown" ? cost.pence : null);
  const pct = (n: number | null) => (n === null ? null : `${n}%`);
  return (
    <Card className="lg:col-span-2">
      <CardHeader>
        <CardTitle>{t("labour.title")}</CardTitle>
        <CardDescription>{t("labour.hint")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <Stat
            label={t("labour.planned")}
            value={t("hours", { n: m.plannedHours })}
            note={
              m.budgetHours !== null
                ? t("labour.ofBudget", {
                    budget: m.budgetHours,
                    pct: pct(m.plannedVsBudget) ?? "—",
                  })
                : t("labour.noBudget")
            }
          />
          <Stat
            label={t("labour.worked")}
            value={m.workedHours === null ? "—" : t("hours", { n: m.workedHours })}
            note={
              m.workedVsPlanned !== null
                ? t("labour.ofPlanned", { pct: m.workedVsPlanned })
                : t("labour.noWorked")
            }
          />
          <Stat
            label={t("labour.openShifts")}
            value={String(row.open_shifts)}
            note={t("labour.training", { n: Math.round((row.training_minutes / 60) * 10) / 10 })}
          />
          <Stat
            label={t("labour.salesPerHour")}
            value={m.salesPerHourPence === null ? "—" : formatPence(m.salesPerHourPence)}
            note={
              row.forecast_sales_pence === null
                ? t("labour.noForecast")
                : t("labour.forecastSales", {
                    sales: formatPence(row.forecast_sales_pence),
                    days: row.forecast_days,
                  })
            }
          />
          <Stat
            label={t("labour.coversPerHour")}
            value={m.coversPerHour === null ? "—" : String(m.coversPerHour)}
            note={
              row.forecast_covers === null
                ? null
                : t("labour.forecastCovers", { n: row.forecast_covers })
            }
          />
        </div>
        {cost.kind === "shown" ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Stat
              label={t("labour.cost")}
              value={formatPence(cost.pence)}
              note={t("labour.costNote")}
            />
            <Stat
              label={t("labour.labourPercent")}
              value={m.labourPercent === null ? "—" : `${m.labourPercent}%`}
              note={t("labour.labourPercentNote")}
            />
            <Stat
              label={t("labour.costVsBudget")}
              value={pct(m.costVsBudget) ?? "—"}
              note={
                row.budget_cost_pence === null
                  ? t("labour.noBudget")
                  : t("labour.costBudget", { budget: formatPence(row.budget_cost_pence) })
              }
            />
          </div>
        ) : cost.kind === "verify" ? (
          <Alert tone="info">{t("labour.costVerify")}</Alert>
        ) : cost.kind === "tooLong" ? (
          <Alert tone="info">{t("labour.costTooLong")}</Alert>
        ) : null}
        <p className="text-muted-foreground text-xs">
          {m.usesWorked ? t("labour.perHourWorked") : t("labour.perHourPlanned")}{" "}
          {t("labour.visibility")}
        </p>
      </CardContent>
    </Card>
  );
}

/** What was recorded for food safety. Not a hygiene rating or proof of compliance. */
export async function FoodSafetyCard({ row }: { row: FoodSafetyRow }) {
  const t = await getTranslations("reports");
  const m = foodSafetyMeasures(row);
  const pct = (n: number | null) => (n === null ? "—" : `${n}%`);
  return (
    <Card className="lg:col-span-2">
      <CardHeader>
        <CardTitle>{t("foodSafety.title")}</CardTitle>
        <CardDescription>{t("foodSafety.hint")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Stat
            label={t("foodSafety.equipmentChecked")}
            value={pct(m.loggedPercent)}
            note={t("ofDue", { done: row.equipment_days_logged, due: row.equipment_days })}
          />
          <Stat
            label={t("foodSafety.outOfRange")}
            value={String(row.out_of_range)}
            note={t("foodSafety.ofReadings", { n: row.readings, pct: pct(m.outOfRangePercent) })}
          />
          <Stat
            label={t("foodSafety.cleaning")}
            value={pct(m.cleaningPercent)}
            note={t("foodSafety.cleaningNote", {
              done: row.cleaning_done,
              late: row.cleaning_late,
              missed: row.cleaning_missed,
            })}
          />
          <Stat
            label={t("foodSafety.deliveries")}
            value={String(row.deliveries)}
            note={t("foodSafety.deliveryIssues", {
              rejected: row.deliveries_rejected,
              issue: row.deliveries_with_issue,
            })}
          />
          <Stat
            label={t("foodSafety.incidents")}
            value={String(row.incidents)}
            note={t("issues.openNow", { n: row.incidents_open })}
          />
          <Stat
            label={t("foodSafety.actions")}
            value={String(row.actions_opened)}
            note={t("foodSafety.actionsNote", {
              resolved: row.actions_resolved,
              median:
                row.actions_median_hours === null
                  ? "—"
                  : t("hours", { n: row.actions_median_hours }),
            })}
          />
        </div>
        <p className="text-muted-foreground text-xs">{t("foodSafety.disclaimer")}</p>
      </CardContent>
    </Card>
  );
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
  const cell = "py-2 px-2 text-right tabular-nums";
  const head = "py-2 px-2 text-right font-medium";
  return (
    <Card className="lg:col-span-2">
      <CardHeader>
        <CardTitle>{t("compare.title")}</CardTitle>
        <CardDescription>{t("compare.hint")}</CardDescription>
      </CardHeader>
      <CardContent>
        <TableScroll>
          <table className="w-full min-w-[40rem] text-sm">
            <caption className="sr-only">{t("compare.title")}</caption>
            <thead>
              <tr className="text-muted-foreground text-xs">
                <th scope="col" className="py-2 pr-2 text-left font-medium">
                  {t("compare.property")}
                </th>
                {show.checklists ? (
                  <th scope="col" className={head}>
                    {t("checklists.completed")}
                  </th>
                ) : null}
                {show.foodSafety ? (
                  <>
                    <th scope="col" className={head}>
                      {t("foodSafety.equipmentChecked")}
                    </th>
                    <th scope="col" className={head}>
                      {t("foodSafety.outOfRange")}
                    </th>
                    <th scope="col" className={head}>
                      {t("foodSafety.cleaning")}
                    </th>
                  </>
                ) : null}
                {show.issues ? (
                  <th scope="col" className={head}>
                    {t("compare.openIssues")}
                  </th>
                ) : null}
                {show.labour ? (
                  <>
                    <th scope="col" className={head}>
                      {t("compare.rotaVsBudget")}
                    </th>
                    <th scope="col" className={head}>
                      {t("labour.salesPerHour")}
                    </th>
                  </>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const fs = r.foodSafety ? foodSafetyMeasures(r.foodSafety) : null;
                const lm = r.labour ? labourMeasures(r.labour) : null;
                return (
                  <tr key={r.id} className="border-border border-t">
                    <th scope="row" className="py-2 pr-2 text-left font-semibold">
                      {r.name}
                    </th>
                    {show.checklists ? (
                      <td className={cell}>
                        {r.ops
                          ? pct(percent(r.ops.checklists.completed, r.ops.checklists.due))
                          : "—"}
                      </td>
                    ) : null}
                    {show.foodSafety ? (
                      <>
                        <td className={cell}>{pct(fs?.loggedPercent ?? null)}</td>
                        <td className={cell}>{r.foodSafety?.out_of_range ?? "—"}</td>
                        <td className={cell}>{pct(fs?.cleaningPercent ?? null)}</td>
                      </>
                    ) : null}
                    {show.issues ? (
                      <td className={cell}>{r.ops ? r.ops.issues.open_now : "—"}</td>
                    ) : null}
                    {show.labour ? (
                      <>
                        <td className={cell}>
                          {lm
                            ? lm.plannedVsBudget === null
                              ? t("hours", { n: lm.plannedHours })
                              : `${t("hours", { n: lm.plannedHours })} · ${lm.plannedVsBudget}%`
                            : "—"}
                        </td>
                        <td className={cell}>
                          {lm?.salesPerHourPence == null ? "—" : formatPence(lm.salesPerHourPence)}
                        </td>
                      </>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableScroll>
      </CardContent>
    </Card>
  );
}
