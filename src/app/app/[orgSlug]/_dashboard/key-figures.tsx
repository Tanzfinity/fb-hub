import { getTranslations } from "next-intl/server";
import { BedDouble, LogOut, UserCheck, UtensilsCrossed, type LucideIcon } from "lucide-react";
import Link from "@/components/ui/link";
import { Card } from "@/components/ui/card";
import { StatTile } from "@/components/ui/stat-tile";
import { can } from "@/core/tenancy";
import type { DashCtx } from "./registry";
import { loadForecasts, loadPmsWindow, loadShiftsToday } from "./data";
import { quickFigures, type QuickFigureKey } from "./quick-figures";

const ICON: Record<QuickFigureKey, LucideIcon> = {
  arrivals: BedDouble,
  departures: LogOut,
  covers: UtensilsCrossed,
  onShift: UserCheck,
};

/** The board's tile: icon, label and figure stacked in the middle of the card. */
const TILE =
  "h-full flex-col items-center justify-center gap-1.5 px-3 py-4 text-center sm:p-4 [&>div]:flex [&>div]:flex-col [&>div]:items-center [&>div>p]:justify-center";

/**
 * Today's four figures in the KPI row (approved boards, 08/12/2026): Arrivals, Departures,
 * Covers and On Shift, from `quickFigures()` over the three request-cached loaders (the same
 * reads as before; no query added). Missing figures use StatTile's words ("Not connected",
 * "Unavailable", "No data"), never a sample number. A tile links to its page only when its gate
 * is open; a tile that offers "Set up" is not itself a link (no link inside a link).
 */
export async function KeyFiguresCard({ ctx }: { ctx: DashCtx }) {
  const { ws, scope, today } = ctx;
  const t = await getTranslations("app.dashboard.keyFigures");
  const base = `/app/${ws.organisation.slug}`;
  const [pms, forecasts, shifts] = await Promise.all([
    loadPmsWindow(ws, scope, today),
    loadForecasts(ws, scope, today),
    loadShiftsToday(ws, scope, today),
  ]);
  const figures = quickFigures({
    pms,
    forecasts,
    shifts,
    today,
    scopeMode: scope.mode,
    base,
    canManagePms: can(ws, "pms.manage"),
  });

  return (
    <ul aria-label={t("label")} className="grid h-full grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
      {figures.map((f) => {
        const value =
          f.value === null ? null : typeof f.value === "number" ? (
            f.value
          ) : (
            <>
              <span aria-hidden>{`${f.value.now} / ${f.value.rostered}`}</span>
              <span className="sr-only">
                {t("onShiftValue", { now: f.value.now, rostered: f.value.rostered })}
              </span>
            </>
          );
        const tile = (
          <StatTile
            icon={ICON[f.key]}
            label={t(f.key)}
            qualifier={f.key === "covers" ? t("forecast") : undefined}
            value={value}
            unavailable={f.missing ?? undefined}
            unavailableHref={f.setUpHref ?? undefined}
            footnote={f.key === "onShift" && f.value !== null ? t("onShiftNote") : undefined}
            className={TILE}
          />
        );
        const linked = f.href && !f.setUpHref;
        return (
          <li key={f.key} className="min-w-0">
            <Card className="h-full min-h-[132px] overflow-hidden">
              {linked ? (
                <Link
                  href={f.href!}
                  data-tile={f.key}
                  className="hover:bg-surface-muted/60 focus-visible:outline-ring block h-full min-w-0 rounded-(--radius-box) outline-offset-[-3px] focus-visible:outline-2"
                >
                  {tile}
                </Link>
              ) : (
                <div data-tile={f.key} className="h-full min-w-0">
                  {tile}
                </div>
              )}
            </Card>
          </li>
        );
      })}
    </ul>
  );
}
