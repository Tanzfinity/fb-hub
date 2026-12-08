import { getTranslations } from "next-intl/server";
import { BedDouble, LogOut, Users, UtensilsCrossed, type LucideIcon } from "lucide-react";
import Link from "@/components/ui/link";
import { can } from "@/core/tenancy";
import { cn } from "@/lib/utils";
import type { DashCtx } from "./registry";
import { loadForecasts, loadPmsWindow, loadShiftsToday } from "./data";
import { quickFigures, type QuickFigure, type QuickFigureKey } from "./quick-figures";

const ICONS: Record<QuickFigureKey, LucideIcon> = {
  arrivals: BedDouble,
  departures: LogOut,
  covers: UtensilsCrossed,
  onShift: Users,
};

/**
 * The phone hero's four quick tiles (board: white tiles on the navy hero, four across): today's
 * Arrivals, Departures, forecast Covers and On Shift. Figures come from `quickFigures` over the
 * loaders the overview already runs (request-cached, so no extra query). A missing figure shows
 * StatTile's word ("Not connected", "Unavailable", "No data"), never a number; a tile links to
 * its page only when its gate is open, or to Set up for people who manage the PMS.
 */
export async function QuickTiles({ ctx }: { ctx: DashCtx }) {
  const { ws, scope, today } = ctx;
  const t = await getTranslations("app.dashboard.quick");
  const tc = await getTranslations("common");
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

  const shown = (f: QuickFigure) =>
    f.value === null
      ? null
      : typeof f.value === "number"
        ? { text: String(f.value), note: f.key === "covers" ? t("coversForecast") : null }
        : {
            text: t("onShiftValue", f.value),
            note: t("onShiftNote", f.value),
          };

  return (
    <ul aria-label={t("label")} className="grid grid-cols-4 gap-2">
      {figures.map((f) => {
        const Icon = ICONS[f.key];
        const value = f.missing ? null : shown(f);
        const href = f.missing && f.setUpHref ? f.setUpHref : f.href;
        const body = (
          <>
            <Icon aria-hidden className="text-accent-text size-6 shrink-0" />
            <span className="text-[12px] leading-tight font-medium">{t(f.key)}</span>
            {value ? (
              <span
                data-slot="stat-value"
                className="text-[20px] leading-tight font-bold tracking-tight tabular-nums"
              >
                {f.key === "onShift" ? (
                  <>
                    <span aria-hidden>{value.text}</span>
                    <span className="sr-only">{value.note}</span>
                  </>
                ) : (
                  value.text
                )}
              </span>
            ) : (
              <span
                data-slot="stat-value"
                className="text-muted-foreground text-[12px] leading-tight font-semibold"
              >
                {tc(f.missing ?? "noData")}
              </span>
            )}
            {f.key === "covers" && value?.note ? (
              <span className="text-muted-foreground text-[11px] leading-tight">{value.note}</span>
            ) : null}
            {f.missing && f.setUpHref ? (
              <span className="text-accent-text text-[12px] font-semibold underline underline-offset-2">
                {tc("setUp")}
              </span>
            ) : null}
          </>
        );
        const tile =
          "bg-surface text-foreground shadow-card border border-(--card-edge) flex h-full min-h-[78px] min-w-0 flex-col items-center justify-center gap-1 rounded-2xl px-1 py-2.5 text-center break-words";
        return (
          <li key={f.key} className="min-w-0" data-tile={f.key}>
            {href ? (
              <Link
                href={href}
                className={cn(
                  tile,
                  "hover:bg-surface-muted focus-visible:outline-accent focus-visible:outline-2 focus-visible:outline-offset-2",
                )}
              >
                {body}
              </Link>
            ) : (
              <div className={tile}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
