import { workspaceCovers, type WorkArea } from "@/core/department-limits";
import { propertyLimits } from "@/core/property-limits";
import { getTranslations } from "next-intl/server";
import Link from "@/components/ui/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import {
  cardMeasures,
  figureStates,
  performanceCan,
} from "@/modules/reporting/performance/figures";
import { loadPerformance } from "@/modules/reporting/performance/load";
import { resolvePerformancePeriod } from "@/modules/reporting/performance/periods";
import { ChangeBadge, value } from "@/modules/reporting/performance/components/performance-block";
import type { DashCtx } from "./registry";
import { gates } from "./gates";
import { twoStepOk } from "@/core/two-step";

/**
 * "Last week": the Performance summary's five business-wide figures for the last complete week,
 * each with its change against the week before (two database calls, in parallel). A failure
 * shows the card's own line, not the page's error.
 */
export async function LastWeekCard({ ctx }: { ctx: DashCtx }) {
  const { ws, scope } = ctx;
  if (!gates.lastWeek(ws)) return null;
  const t = await getTranslations("performance");
  const periods = resolvePerformancePeriod({ kind: "week", today: ctx.today });
  const data = await loadPerformance(ws, scope.properties, { ...periods, lastYear: null }).catch(
    () => null,
  );
  // The workspace answers for whole-property people; only someone in one department, whose
  // property may have no kitchen or bar, needs the shared look-up (stock figures).
  const known = workspaceCovers(ws, "stock", null);
  const limits =
    known === null && ws.permissions.has("stock.manage")
      ? await propertyLimits(ws)
      : { covers: (area: WorkArea) => workspaceCovers(ws, area, null) === true };
  const states = figureStates({
    can: performanceCan(ws, limits),
    module: (k) => ws.enabledModules.has(k as never),
    orgModule: (k) => ws.orgModules.has(k as never),
    aal2: twoStepOk(ws),
  });
  const href = `/app/${ws.organisation.slug}/reports/performance?period=week`;

  return (
    <Card className="flex h-full flex-col">
      <CardHeader
        className="pb-2"
        action={<span className="text-muted-foreground text-xs font-medium">{t("card.body")}</span>}
      >
        <CardTitle>{t("card.title")}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-4">
        {data ? (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {cardMeasures(states).map((m) => {
              const s = states[m.key];
              const shown = s === "shown" ? value(m, data.current.total) : null;
              const note =
                s === "verify"
                  ? t("notes.verify")
                  : s === "off"
                    ? t("notes.off")
                    : m.key === "labourPct" && shown == null
                      ? t("notes.noTakings")
                      : null;
              return (
                <li key={m.key} className="bg-surface-muted/40 flex flex-col gap-1 rounded-lg p-3">
                  <span className="text-muted-foreground text-xs font-medium">
                    {t(`fig.${m.key}`)}
                  </span>
                  {note ? (
                    <span className="text-muted-foreground text-sm">{note}</span>
                  ) : (
                    <>
                      <span className="text-2xl font-bold tabular-nums">{shown ?? "—"}</span>
                      {/* Five boxes in half a row are narrow: the words go under the change. */}
                      <span className="md:[&>*]:flex-wrap md:[&>*]:whitespace-normal">
                        <ChangeBadge
                          t={t}
                          m={m}
                          now={data.current.total}
                          before={data.previous.total}
                          label={t("card.body")}
                        />
                      </span>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <Alert tone="warning">{t("card.loadFailed")}</Alert>
        )}
        <Link href={href} className="text-sm font-semibold underline-offset-4 hover:underline">
          {t("card.see")}
        </Link>
      </CardContent>
    </Card>
  );
}
