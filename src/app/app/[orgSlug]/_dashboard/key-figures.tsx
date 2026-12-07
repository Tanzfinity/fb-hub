import { getTranslations } from "next-intl/server";
import { ConciergeBell, LogIn, UserCheck } from "lucide-react";
import Link from "@/components/ui/link";
import { Card } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { StatTile, StatTileRow } from "@/components/ui/stat-tile";
import type { DashCtx } from "./registry";
import { loadEventsToday, loadForecasts, loadPmsWindow, loadShiftsToday } from "./data";
import { coversByDay, eventsToday, pmsToday, shiftCounts } from "./shape";

const bold = (chunks: React.ReactNode) => <b className="text-foreground font-semibold">{chunks}</b>;

/**
 * Headline figures for today: hotel arrivals, forecast covers and who is on shift. Each tile
 * shows only when its module and permission allow, and links to its page.
 */
export async function KeyFiguresCard({ ctx }: { ctx: DashCtx }) {
  const { ws, scope, today } = ctx;
  const t = await getTranslations("app.dashboard.keyFigures");
  const te = await getTranslations("events.types");
  const base = `/app/${ws.organisation.slug}`;
  const [pms, forecasts, events, shifts] = await Promise.all([
    loadPmsWindow(ws, scope, today),
    loadForecasts(ws, scope, today),
    loadEventsToday(ws, scope, today),
    loadShiftsToday(ws, scope, today),
  ]);

  const tiles: { key: string; href: string; node: React.ReactNode }[] = [];
  let failedAny = false;

  if (pms.error !== "hidden") {
    const figures = pms.data ? pmsToday(pms.data, today, scope.mode) : null;
    if (pms.error) failedAny = true;
    tiles.push({
      key: "arrivals",
      href: `${base}/today`,
      node: (
        <StatTile
          icon={LogIn}
          tone="accent"
          label={t("arrivals")}
          qualifier={t("today")}
          value={figures ? figures.arrivals : "—"}
          pill={
            figures?.pill
              ? {
                  tone: "success",
                  text:
                    figures.pill.kind === "occupancy"
                      ? t("occupied", { pct: figures.pill.pct })
                      : t("roomsOccupied", { count: figures.pill.rooms }),
                }
              : undefined
          }
          footnote={
            figures ? t.rich("departures", { count: figures.departures, b: bold }) : t("noFigures")
          }
          className="h-full p-5 sm:p-6"
        />
      ),
    });
  }

  if (forecasts.error !== "hidden") {
    if (forecasts.error || events.error === "failed") failedAny = true;
    const covers = forecasts.data ? coversByDay(forecasts.data, [today])[0].covers : null;
    const ev = events.data ? eventsToday(events.data) : null;
    tiles.push({
      key: "covers",
      href: `${base}/rota/planning`,
      node: (
        <StatTile
          icon={ConciergeBell}
          tone="warning"
          label={t("covers")}
          qualifier={t("forecastToday")}
          value={covers ?? "—"}
          pill={
            ev?.largest
              ? {
                  tone: "warning",
                  text: t("eventPill", {
                    type: te(ev.largest.type as never),
                    guests: ev.largest.guests,
                  }),
                }
              : covers === null
                ? { tone: "neutral", text: t("noForecast") }
                : undefined
          }
          footnote={
            ev ? t.rich("eventsToday", { count: ev.count, guests: ev.guests, b: bold }) : undefined
          }
          className="h-full p-5 sm:p-6"
        />
      ),
    });
  }

  if (shifts.error !== "hidden") {
    if (shifts.error) failedAny = true;
    const counts = shifts.data
      ? shiftCounts(shifts.data.shifts, shifts.data.entries, shifts.data.now, shifts.data.timeOn, {
          onLeave: shifts.data.onLeave,
          openBreaks: shifts.data.openBreaks,
        })
      : null;
    tiles.push({
      key: "shifts",
      href: `${base}/rota?view=day`,
      node: (
        <StatTile
          icon={UserCheck}
          tone="info"
          label={t("onShift")}
          qualifier={t("now")}
          value={counts ? counts.onShiftNow : "—"}
          pill={
            counts?.late ? { tone: "danger", text: t("late", { count: counts.late }) } : undefined
          }
          footnote={counts ? t.rich("onRota", { count: counts.onRotaToday, b: bold }) : undefined}
          className="h-full p-5 sm:p-6"
        />
      ),
    });
  }

  if (tiles.length === 0) return null;
  return (
    <Card className="flex h-full flex-col overflow-hidden" aria-label={t("label")} role="group">
      <StatTileRow className="flex-1">
        {tiles.map((tile) => (
          <Link
            key={tile.key}
            href={tile.href}
            data-tile={tile.key}
            className="hover:bg-surface-muted/60 focus-visible:outline-ring block min-w-0 outline-offset-[-3px] focus-visible:outline-2"
          >
            {tile.node}
          </Link>
        ))}
      </StatTileRow>
      {failedAny ? (
        <div className="px-5 pb-5">
          <Alert tone="warning">{t("loadFailed")}</Alert>
        </div>
      ) : null}
    </Card>
  );
}
