import { useTranslations } from "next-intl";
import { BedDouble, Clock, FlaskConical } from "lucide-react";
import Link from "@/components/ui/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/feedback";
import { nowMs } from "@/core/time";
import { isStale, occupancyLabel, syncTime, type DayFigures } from "../format";

/**
 * Today screen: the selected property's hotel figures for today (arrivals, departures,
 * in house and occupancy), tomorrow's arrivals and when they last synced. Read-only;
 * the page shows it only with the module and pms.view.
 */
export function PmsTodayCard({
  figures,
  tomorrow,
  practice,
  syncedAt,
  settingsHref = null,
  now = nowMs(),
}: {
  figures: DayFigures | null;
  tomorrow: DayFigures | null;
  practice: boolean;
  syncedAt: string | null;
  /** Settings → Integrations, only for people with pms.manage. */
  settingsHref?: string | null;
  /** The time to judge staleness against (ms); defaults to now. */
  now?: number;
}) {
  const t = useTranslations("pms.today");
  const occupancy = figures ? occupancyLabel(figures.occupancy_pct) : null;
  const stale = syncedAt ? isStale(syncedAt, now) : false;

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center gap-3">
        <BedDouble className="text-primary size-5" aria-hidden />
        <CardTitle>{t("title")}</CardTitle>
        {practice ? (
          <Badge tone="warning">
            <FlaskConical aria-hidden />
            {t("practice")}
          </Badge>
        ) : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        {!figures ? (
          <div className="flex flex-col gap-1">
            <p className="font-medium">{t("noFigures")}</p>
            <p className="text-muted-foreground">{t("noFiguresHint")}</p>
          </div>
        ) : (
          <dl className="grid grid-cols-2 gap-3">
            <Figure label={t("arrivals")}>
              <Value>{figures.arrivals_rooms}</Value>
              <Sub>
                {t("roomsGuests", {
                  rooms: figures.arrivals_rooms,
                  guests: figures.arrivals_guests,
                })}
              </Sub>
            </Figure>
            <Figure label={t("departures")}>
              <Value>{figures.departures_rooms}</Value>
              <Sub>{t("departuresLeft", { rooms: figures.departures_left_rooms })}</Sub>
            </Figure>
            <Figure label={t("inHouse")}>
              <Value>{figures.inhouse_rooms}</Value>
              <Sub>
                {t("roomsGuests", {
                  rooms: figures.inhouse_rooms,
                  guests: figures.inhouse_guests,
                })}
              </Sub>
            </Figure>
            <Figure label={t("occupancy")}>
              {occupancy ? (
                <Value>{occupancy}</Value>
              ) : settingsHref ? (
                <Link
                  href={settingsHref}
                  className="text-primary inline-block min-h-6 font-semibold hover:underline"
                >
                  {t("addRooms")}
                </Link>
              ) : (
                <Sub>{t("addRooms")}</Sub>
              )}
            </Figure>
          </dl>
        )}
        {tomorrow ? (
          <p>
            {t("tomorrow", { rooms: tomorrow.arrivals_rooms, guests: tomorrow.arrivals_guests })}
          </p>
        ) : null}
        {syncedAt ? (
          stale ? (
            <p className="text-warning flex items-center gap-1.5 text-xs font-semibold">
              <Clock className="size-3.5" aria-hidden />
              {t("lastUpdated", { time: syncTime(syncedAt, now) })}
            </p>
          ) : (
            <p className="text-muted-foreground text-xs">
              {t("synced", { time: syncTime(syncedAt, now) })}
            </p>
          )
        ) : null}
      </CardContent>
    </Card>
  );
}

function Figure({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-muted-foreground text-xs font-semibold">{label}</dt>
      <dd className="flex flex-col gap-0.5">{children}</dd>
    </div>
  );
}

function Value({ children }: { children: React.ReactNode }) {
  return <span className="text-2xl font-extrabold tabular-nums">{children}</span>;
}

function Sub({ children }: { children: React.ReactNode }) {
  return <span className="text-muted-foreground text-xs">{children}</span>;
}
