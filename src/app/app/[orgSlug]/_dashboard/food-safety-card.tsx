import { getTranslations } from "next-intl/server";
import Link from "@/components/ui/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { Gauge } from "@/components/charts/gauge";
import { cn } from "@/lib/utils";
import type { DashCtx } from "./registry";
import { loadAllergenCounts, loadChecksToday, loadChecksWeek, loadFoodSafetyWeek } from "./data";
import { categoryToday, foodSafetyScore, type Ratio } from "./shape";
import { gates } from "./gates";

/** Below this a bar uses the warning colour (its % is always written as text too). */
const WARN_BELOW = 80;

/**
 * Food safety records done on the day they were due over the last 7 days, with the parts
 * behind the score. A summary of records, not a compliance rating.
 */
export async function FoodSafetyCard({ ctx }: { ctx: DashCtx }) {
  const { ws, scope, today } = ctx;
  const t = await getTranslations("app.dashboard.foodSafety");
  const tc = await getTranslations("app.dashboard.charts");
  const [week, checksToday, checksWeek, allergens] = await Promise.all([
    loadFoodSafetyWeek(ws, scope, today),
    loadChecksToday(ws, scope),
    gates.checksWeek(ws) ? loadChecksWeek(ws, scope, today) : null,
    loadAllergenCounts(ws),
  ]);
  if (week.error === "hidden") return null;

  const onTime = checksWeek?.data?.onTime ? checksWeek.data : null;
  const score = week.data ? foodSafetyScore(week.data, onTime?.total ?? undefined) : null;

  const rows: { key: string; label: string; ratio: Ratio }[] = [];
  if (score) {
    rows.push({ key: "temperatures", label: t("temperatures"), ratio: score.temperatures });
    rows.push({ key: "cleaning", label: t("cleaning"), ratio: score.cleaning });
  }
  if (onTime?.categories) {
    for (const c of ["opening", "closing"] as const) {
      const { due, onTime: done } = onTime.categories[c];
      rows.push({
        key: c,
        label: t(c),
        ratio: { done, due, pct: due > 0 ? Math.round((done / due) * 100) : null },
      });
    }
  } else if (checksToday.data) {
    rows.push({
      key: "opening",
      label: t("openingToday"),
      ratio: categoryToday(checksToday.data, "opening"),
    });
    rows.push({
      key: "closing",
      label: t("closingToday"),
      ratio: categoryToday(checksToday.data, "closing"),
    });
  }
  const failed =
    week.error === "failed" || checksToday.error === "failed" || allergens.error === "failed";

  return (
    <Card className="flex h-full flex-col">
      <CardHeader
        className="pb-2"
        action={<span className="text-muted-foreground text-xs font-medium">{t("last7")}</span>}
      >
        <CardTitle>{t("title")}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-4">
        {score ? (
          <Gauge
            value={score.pct}
            label={t("gaugeLabel")}
            noDataLabel={tc("noData")}
            caption={t("doneOnTime")}
            size={240}
            shape="semi"
            className="mx-auto w-full max-w-[240px]"
          />
        ) : null}
        {rows.length ? (
          <dl className="grid grid-cols-1 gap-x-5 gap-y-3.5 min-[420px]:grid-cols-2">
            {rows.map((r) => (
              <div
                key={r.key}
                className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-1.5 text-xs"
              >
                <dt className="text-muted-foreground">{r.label}</dt>
                <dd
                  className={cn(
                    "font-bold tabular-nums",
                    r.ratio.pct === null
                      ? "text-muted-foreground font-medium"
                      : r.ratio.pct < WARN_BELOW
                        ? "text-warning"
                        : "text-accent-text",
                  )}
                >
                  {r.ratio.pct === null ? t("nothingDue") : `${r.ratio.pct}%`}
                </dd>
                <dd
                  className="bg-surface-muted col-span-2 h-1.5 overflow-hidden rounded-full"
                  aria-hidden
                >
                  <div
                    className={cn(
                      "h-full rounded-full",
                      r.ratio.pct !== null && r.ratio.pct < WARN_BELOW ? "bg-warning" : "bg-accent",
                    )}
                    style={{ width: `${r.ratio.pct ?? 0}%` }}
                  />
                </dd>
              </div>
            ))}
          </dl>
        ) : null}
        {score || allergens.data ? (
          <ul className="text-muted-foreground flex flex-col gap-1 text-xs">
            {score ? (
              <li>
                {t("deliveries", {
                  total: score.deliveries.total,
                  problems: score.deliveries.problems,
                })}
              </li>
            ) : null}
            {allergens.data ? (
              <li>
                {t("dishes", { approved: allergens.data.approved, total: allergens.data.total })}
              </li>
            ) : null}
          </ul>
        ) : null}
        {failed ? <Alert tone="warning">{t("loadFailed")}</Alert> : null}
        {gates.inspectionPack(ws) ? (
          <Button variant="outline" asChild className="mt-auto w-full">
            <Link href={`/app/${ws.organisation.slug}/food-safety/records`}>
              {t("inspectionPack")}
            </Link>
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}
