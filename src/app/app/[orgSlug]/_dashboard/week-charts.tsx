import { getTranslations } from "next-intl/server";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { BarChart } from "@/components/charts/bar-chart";
import { LineChart } from "@/components/charts/line-chart";
import { GroupedBarChart } from "@/components/charts/grouped-bar-chart";
import { chartScale, percentTicks } from "@/components/charts/scale";
import type { DashCtx } from "./registry";
import { loadChecksWeek, loadForecasts, loadPmsWindow } from "./data";
import { checksDaily, coversByDay, pmsByDay, weekWindow } from "./shape";
import { dayLabel } from "./format";

type T = Awaited<ReturnType<typeof getTranslations<"app.dashboard.charts">>>;

function ChartCard({
  title,
  period,
  subtitle,
  children,
}: {
  title: string;
  period: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <Card className="flex h-full flex-col">
      <CardHeader
        className="pb-2"
        action={<span className="text-muted-foreground text-xs font-medium">{period}</span>}
      >
        <CardTitle>{title}</CardTitle>
        {subtitle ? <p className="text-muted-foreground text-xs">{subtitle}</p> : null}
      </CardHeader>
      <CardContent className="flex-1">{children}</CardContent>
    </Card>
  );
}

const empty = (text: string) => (
  <p className="text-muted-foreground py-10 text-center text-sm">{text}</p>
);
const labelsOf = (t: T) => ({ toggle: t("showTable"), noData: t("noData") });

/** Checks done (or on time, when the database can say) each day over the last 7 days. */
export async function ChecksWeekCard({ ctx }: { ctx: DashCtx }) {
  const t = await getTranslations("app.dashboard.charts");
  const week = await loadChecksWeek(ctx.ws, ctx.scope, ctx.today);
  if (week.error === "hidden") return null;
  const title = week.data && !week.data.onTime ? t("checksDone") : t("checksOnTime");
  if (!week.data)
    return (
      <ChartCard title={title} period={t("last7")}>
        <Alert tone="warning">{t("loadFailed")}</Alert>
      </ChartCard>
    );
  const days = checksDaily(week.data.daily);
  if (days.every((d) => d.pct === null))
    return (
      <ChartCard title={title} period={t("last7")}>
        {empty(t("noChecks"))}
      </ChartCard>
    );
  const data = days.map((d) => ({
    label: dayLabel(d.day, ctx.today, t("today")),
    value: d.pct,
    highlight: d.day === ctx.today,
  }));
  const pct = (n: number) => `${n}%`;
  return (
    <ChartCard title={title} period={t("last7")}>
      <BarChart
        data={data}
        max={100}
        ticks={percentTicks}
        format={pct}
        summary={t("checksSummary", {
          title,
          list: data
            .map((d) => `${d.label} ${d.value === null ? t("noData") : pct(d.value)}`)
            .join(", "),
        })}
        table={{
          caption: t("checksTable", { title }),
          columns: [t("day"), week.data.onTime ? t("onTime") : t("done")],
        }}
        labels={labelsOf(t)}
      />
    </ChartCard>
  );
}

/** Forecast covers for today and the next six days. */
export async function CoversWeekCard({ ctx }: { ctx: DashCtx }) {
  const t = await getTranslations("app.dashboard.charts");
  const rows = await loadForecasts(ctx.ws, ctx.scope, ctx.today);
  if (rows.error === "hidden") return null;
  if (!rows.data)
    return (
      <ChartCard title={t("covers")} period={t("next7")}>
        <Alert tone="warning">{t("loadFailed")}</Alert>
      </ChartCard>
    );
  const days = coversByDay(rows.data, weekWindow(ctx.today, "ahead"));
  if (days.every((d) => d.covers === null))
    return (
      <ChartCard title={t("covers")} period={t("next7")}>
        {empty(t("noCovers"))}
      </ChartCard>
    );
  const data = days.map((d) => ({
    label: dayLabel(d.day, ctx.today, t("today")),
    value: d.covers,
    highlight: d.day === ctx.today,
  }));
  const scale = chartScale(Math.max(...days.map((d) => d.covers ?? 0)));
  const todayValue = days[0].covers;
  return (
    <ChartCard title={t("covers")} period={t("next7")}>
      <LineChart
        data={data}
        max={scale.max}
        ticks={scale.ticks}
        format={String}
        summary={t("coversSummary", {
          list: data.map((d) => `${d.label} ${d.value ?? t("noData")}`).join(", "),
        })}
        table={{ caption: t("coversTable"), columns: [t("day"), t("forecast")] }}
        labels={labelsOf(t)}
        area
        tone="covers"
        callout={
          todayValue === null
            ? undefined
            : { index: 0, text: t("coversCallout", { count: todayValue }) }
        }
      />
    </ChartCard>
  );
}

/** Rooms occupied, arriving and departing for today and the next six days. */
export async function RoomsWeekCard({ ctx }: { ctx: DashCtx }) {
  const t = await getTranslations("app.dashboard.charts");
  const td = await getTranslations("app.dashboard");
  const rows = await loadPmsWindow(ctx.ws, ctx.scope, ctx.today);
  if (rows.error === "hidden") return null;
  const scopeName =
    ctx.scope.mode === "all" ? td("allProperties") : (ctx.scope.current?.name ?? "");
  if (!rows.data)
    return (
      <ChartCard title={t("rooms")} period={t("next7")}>
        <Alert tone="warning">{t("loadFailed")}</Alert>
      </ChartCard>
    );
  if (rows.data.length === 0)
    return (
      <ChartCard title={t("rooms")} period={t("next7")} subtitle={scopeName}>
        {empty(t("noRooms"))}
      </ChartCard>
    );
  const days = pmsByDay(rows.data, weekWindow(ctx.today, "ahead"));
  const scale = chartScale(
    Math.max(...days.map((d) => Math.max(d.occupied, d.arrivals, d.departures))),
  );
  const data = days.map((d) => ({
    label: dayLabel(d.day, ctx.today, t("today")),
    values: { occupied: d.occupied, arrivals: d.arrivals, departures: d.departures },
    highlight: d.day === ctx.today,
  }));
  return (
    <ChartCard title={t("rooms")} period={t("next7")} subtitle={scopeName}>
      <GroupedBarChart
        series={[
          { key: "occupied", label: t("occupied"), tone: "base" },
          { key: "arrivals", label: t("arrivals"), tone: "accent" },
          { key: "departures", label: t("departures"), tone: "sea" },
        ]}
        data={data}
        max={scale.max}
        ticks={scale.ticks}
        format={String}
        summary={t("roomsSummary", {
          scope: scopeName,
          list: days
            .map((d, i) =>
              t("roomsDay", {
                day: data[i].label,
                occupied: d.occupied,
                arrivals: d.arrivals,
                departures: d.departures,
              }),
            )
            .join("; "),
        })}
        table={{ caption: t("roomsTable"), firstColumn: t("day") }}
        labels={labelsOf(t)}
      />
    </ChartCard>
  );
}
