import { getTranslations } from "next-intl/server";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { BarChart } from "@/components/charts/bar-chart";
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

const WEEKDAY = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" });

/**
 * Covers Forecast (approved boards, 08/12/2026): the rota's forecast covers for each day from
 * today to six days ahead (the window `loadForecasts` already reads), as bars labelled with
 * weekday names, and the total. The data is daily, so the board's hourly axis is a recorded
 * deviation. Rota managers only (the forecasts are theirs), as before.
 */
export async function CoversForecastCard({ ctx }: { ctx: DashCtx }) {
  const rows = await loadForecasts(ctx.ws, ctx.scope, ctx.today);
  if (rows.error === "hidden") return null;
  const t = await getTranslations("app.dashboard.charts");
  const tf = await getTranslations("app.dashboard.coversForecast");
  const days = rows.data ? coversByDay(rows.data, weekWindow(ctx.today, "ahead")) : [];
  const known = days.filter((d) => d.covers !== null);
  const total = known.reduce((n, d) => n + (d.covers ?? 0), 0);

  return (
    <Card className="flex h-full min-w-0 flex-col">
      <CardHeader
        className="pb-2"
        action={
          rows.data && known.length > 0 ? (
            <span className="bg-surface-muted inline-flex items-baseline gap-1.5 rounded-[10px] px-3 py-1 text-sm">
              {tf("total")} <b className="text-lg font-bold tabular-nums">{total}</b>
              {/* A total over some days only says so: it is not the week's total. */}
              {known.length < days.length ? (
                <span className="text-muted-foreground text-xs">
                  {tf("partial", { known: known.length, days: days.length })}
                </span>
              ) : null}
            </span>
          ) : undefined
        }
      >
        <CardTitle className="sm:text-xl">{tf("title")}</CardTitle>
        <p className="text-muted-foreground text-xs">{tf("period")}</p>
      </CardHeader>
      <CardContent className="flex-1">
        {!rows.data ? (
          <Alert tone="warning">{t("loadFailed")}</Alert>
        ) : known.length === 0 ? (
          empty(tf("empty"))
        ) : (
          (() => {
            const data = days.map((d) => ({
              label: WEEKDAY.format(new Date(`${d.day}T12:00:00Z`)),
              value: d.covers,
              highlight: d.day === ctx.today,
            }));
            const scale = chartScale(Math.max(...known.map((d) => d.covers ?? 0)));
            return (
              <BarChart
                data={data}
                max={scale.max}
                ticks={scale.ticks}
                format={String}
                summary={tf(known.length < days.length ? "summaryPartial" : "summary", {
                  list: data
                    .map(
                      (d, i) =>
                        `${d.label}${i === 0 ? ` (${t("today")})` : ""} ${d.value ?? tf("noForecast")}`,
                    )
                    .join(", "),
                  total,
                  known: known.length,
                  days: days.length,
                })}
                table={{ caption: tf("table"), columns: [t("day"), t("forecast")] }}
                labels={{ toggle: t("showTable"), noData: tf("noForecast") }}
                markMissing
              />
            );
          })()
        )}
      </CardContent>
    </Card>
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
