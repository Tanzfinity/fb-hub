import { useTranslations } from "next-intl";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
  const shown = days.filter((d) => byDay.has(d.date));
  const missing = days.filter((d) => !byDay.has(d.date));
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
        <CardDescription>{t("hint")}</CardDescription>
      </CardHeader>
      <CardContent>
        {shown.length ? (
          <ul className="divide-border flex flex-col divide-y">
            {shown.map(({ date, label }) => {
              const f = byDay.get(date)!;
              const occupancy = occupancyLabel(f.occupancy_pct);
              const time = syncTime(f.synced_at, now);
              return (
                <li
                  key={date}
                  className="flex flex-col gap-2 py-3 first:pt-0 md:flex-row md:items-start md:gap-4"
                >
                  <div className="md:w-52">
                    <h3 className="font-semibold">{label}</h3>
                    <p className="text-muted-foreground text-sm">
                      {f.source === "practice" ? (
                        <strong className="text-warning">{tt("practice")} · </strong>
                      ) : null}
                      {isStale(f.synced_at, now) ? (
                        <strong className="text-warning">{tt("lastUpdated", { time })}</strong>
                      ) : (
                        tt("synced", { time })
                      )}
                    </p>
                  </div>
                  <dl className="grid flex-1 grid-cols-2 gap-2 sm:grid-cols-4">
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
                </li>
              );
            })}
          </ul>
        ) : null}
        {missing.length ? (
          <p className="text-muted-foreground">
            {shown.length ? `${missing.map((d) => d.label).join(", ")}: ` : null}
            {tt("noFigures")}
          </p>
        ) : null}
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
      <dt className="text-muted-foreground text-sm font-semibold">{label}</dt>
      <dd className="flex flex-col">
        <span className="font-bold tabular-nums">{value}</span>
        {children ? <span className="text-muted-foreground text-sm">{children}</span> : null}
      </dd>
    </div>
  );
}
