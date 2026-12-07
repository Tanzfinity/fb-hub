import { getTranslations } from "next-intl/server";
import Link from "@/components/ui/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import type { DashCtx } from "./registry";
import { loadChecksToday, loadChecksWeek } from "./data";
import { categoryToday } from "./shape";
import { gates, scopeKey } from "./gates";
import { FoodSafetyFigures, type FoodSafetyRowView } from "./food-safety-figures";

/**
 * Food safety records done on the day they were due over the last 7 days, with the parts
 * behind the score. A summary of records, not a compliance rating.
 *
 * Only the checks are read here, and they are the same request-cached reads as the cards
 * above (one database call each per page). The 7-day temperatures, cleaning, deliveries and
 * dishes load after the first paint (see `FoodSafetyFigures`).
 */
export async function FoodSafetyCard({ ctx }: { ctx: DashCtx }) {
  const { ws, scope, today } = ctx;
  if (!gates.foodSafety(ws)) return null;
  const [t, tc, checksToday, checksWeek] = await Promise.all([
    getTranslations("app.dashboard.foodSafety"),
    getTranslations("app.dashboard.charts"),
    loadChecksToday(ws, scope),
    gates.checksWeek(ws) ? loadChecksWeek(ws, scope, today) : null,
  ]);

  const onTime = checksWeek?.data?.onTime ? checksWeek.data : null;
  const rows: FoodSafetyRowView[] = [];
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

  return (
    <Card className="flex h-full flex-col">
      <CardHeader
        className="pb-2"
        action={<span className="text-muted-foreground text-xs font-medium">{t("last7")}</span>}
      >
        <CardTitle>{t("title")}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-4">
        {/* Keyed on the scope: after a property switch the figures load again for it. */}
        <FoodSafetyFigures
          key={scopeKey(scope)}
          orgSlug={ws.organisation.slug}
          checks={onTime?.total ?? null}
          checkRows={rows}
          checksFailed={checksToday.error === "failed" || checksWeek?.error === "failed"}
          labels={{
            temperatures: t("temperatures"),
            cleaning: t("cleaning"),
            gaugeLabel: t("gaugeLabel"),
            doneOnTime: t("doneOnTime"),
            noData: tc("noData"),
            nothingDue: t("nothingDue"),
            loading: t("loading"),
            loadFailed: t("loadFailed"),
          }}
        />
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
