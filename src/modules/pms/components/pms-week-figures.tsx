import { useTranslations } from "next-intl";
import { BedDouble, Clock, FlaskConical } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/feedback";
import { nowMs } from "@/core/time";
import { figuresByDay, isStale, occupancyLabel, syncTime, type DayFigures } from "../format";

/**
 * Week plan: a read-only row per day of hotel figures (arrivals, departures, in house,
 * occupancy) beside the forecast the manager types, with the sync time and the
 * "Practice figures" label. A list, not a table, so it fits 360 px without sideways scroll.
 */
export function PmsWeekFigures({
  days,
  figures,
  now = nowMs(),
}: {
  days: { date: string; label: string }[];
  figures: DayFigures[];
  /** The time to judge staleness against (ms); defaults to now. */
  now?: number;
}) {
  const t = useTranslations("pms.week");
  const tt = useTranslations("pms.today");
  const byDay = figuresByDay(figures);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <BedDouble className="text-primary size-5" aria-hidden />
          {t("title")}
        </CardTitle>
        <CardDescription>{t("hint")}</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="divide-border flex flex-col divide-y">
          {days.map(({ date, label }) => {
            const f = byDay.get(date);
            const occupancy = f ? occupancyLabel(f.occupancy_pct) : null;
            const time = f ? syncTime(f.synced_at, now) : "";
            return (
              <li key={date} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <h3 className="text-sm font-semibold">{label}</h3>
                  {f && f.source === "practice" ? (
                    <Badge tone="warning">
                      <FlaskConical aria-hidden />
                      {tt("practice")}
                    </Badge>
                  ) : null}
                  {f ? (
                    isStale(f.synced_at, now) ? (
                      <span className="text-warning flex items-center gap-1 text-xs font-semibold">
                        <Clock className="size-3.5" aria-hidden />
                        {tt("lastUpdated", { time })}
                      </span>
                    ) : (
                      <span className="text-muted-foreground text-xs">
                        {tt("synced", { time })}
                      </span>
                    )
                  ) : null}
                </div>
                {f ? (
                  <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                    <Cell label={t("arrivals")} value={f.arrivals_rooms}>
                      {t("guests", { guests: f.arrivals_guests })}
                    </Cell>
                    <Cell label={t("departures")} value={f.departures_rooms}>
                      {tt("departuresLeft", { rooms: f.departures_left_rooms })}
                    </Cell>
                    <Cell label={t("inHouse")} value={f.inhouse_rooms}>
                      {t("guests", { guests: f.inhouse_guests })}
                    </Cell>
                    <Cell label={t("occupancy")} value={occupancy ?? t("occupancyMissing")}>
                      {occupancy ? null : tt("addRooms")}
                    </Cell>
                  </dl>
                ) : (
                  <p className="text-muted-foreground text-sm">{tt("noFigures")}</p>
                )}
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

function Cell({
  label,
  value,
  children,
}: {
  label: string;
  value: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col">
      <dt className="text-muted-foreground text-xs font-semibold">{label}</dt>
      <dd className="flex flex-col">
        <span className="text-lg font-bold tabular-nums">{value}</span>
        {children ? <span className="text-muted-foreground text-xs">{children}</span> : null}
      </dd>
    </div>
  );
}
