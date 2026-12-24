import { getTranslations } from "next-intl/server";
import {
  AlertTriangle,
  CalendarDays,
  ClipboardCheck,
  Inbox,
  PackageX,
  PoundSterling,
  ShieldAlert,
  SprayCan,
  Thermometer,
  UserCheck,
  Users,
  UtensilsCrossed,
  Wheat,
  type LucideIcon,
} from "lucide-react";
import type { NavGroupKey } from "@/components/app-shell/nav-model";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import Link from "@/components/ui/link";
import { StatTile } from "@/components/ui/stat-tile";
import { formatPence } from "@/core/money";
import {
  loadAllergenCounts,
  loadApprovals,
  loadChecksToday,
  loadEventsToday,
  loadFoodSafetyWeek,
  loadForecasts,
  loadLabour,
  loadShiftsToday,
} from "../../_dashboard/data";
import { gates } from "../../_dashboard/gates";
import type { DashCtx } from "../../_dashboard/registry";
import type { Workspace } from "@/core/tenancy";
import {
  AREA_FIGURE_SOURCES,
  areaFigures,
  type AreaFigure,
  type AreaFigureKey,
  type FigureInputs,
  type FigureSource,
} from "./figures";

const ICON: Record<AreaFigureKey, LucideIcon> = {
  checksDone: ClipboardCheck,
  checksOverdue: AlertTriangle,
  approvals: Inbox,
  covers: UtensilsCrossed,
  eventsToday: CalendarDays,
  eventGuests: Users,
  dishesApproved: Wheat,
  onShift: UserCheck,
  onLeave: CalendarDays,
  labour: PoundSterling,
  tempsOutOfRange: Thermometer,
  incidentsOpen: ShieldAlert,
  deliveriesRejected: PackageX,
  cleaningMissed: SprayCan,
};

/** The same gate each loader checks before it queries. */
const OPEN: Record<FigureSource, (ws: Workspace) => boolean> = {
  checks: gates.checksToday,
  approvals: gates.approvals,
  shifts: gates.shifts,
  forecasts: gates.covers,
  events: gates.events,
  allergens: gates.allergens,
  foodSafety: gates.foodSafety,
  labour: gates.labour,
};

/** Whether the area has at least one figure the person may see. */
export function hasFigures(ws: Workspace, area: NavGroupKey): boolean {
  return (AREA_FIGURE_SOURCES[area] ?? []).some((s) => OPEN[s](ws));
}

/** Reads only the loaders the area's figures use (each request-cached and gated). */
export async function loadAreaInputs(
  ctx: DashCtx,
  sources: readonly FigureSource[],
): Promise<FigureInputs> {
  const { ws, scope, today } = ctx;
  const read: Record<FigureSource, () => Promise<unknown>> = {
    checks: () => loadChecksToday(ws, scope),
    approvals: () => loadApprovals(ws),
    shifts: () => loadShiftsToday(ws, scope, today),
    forecasts: () => loadForecasts(ws, scope, today),
    events: () => loadEventsToday(ws, scope, today),
    allergens: () => loadAllergenCounts(ws),
    foodSafety: () => loadFoodSafetyWeek(ws, scope, today),
    labour: () => loadLabour(ws, scope, today),
  };
  const results = await Promise.all(sources.map((s) => read[s]()));
  return Object.fromEntries(sources.map((s, i) => [s, results[i]])) as FigureInputs;
}

type FigureT = Awaited<ReturnType<typeof getTranslations<"areaDashboard.figures">>>;

/** A figure's value and its note in words, the same on the area dashboards and in Reports. */
export function figureWords(t: FigureT) {
  return {
    show: (f: AreaFigure) => {
      const v = f.value;
      if (v === null) return null;
      if (typeof v === "number") return v;
      if ("done" in v) return t("ofTotal", { done: v.done, total: v.total });
      if ("now" in v) return t("ofTotal", { done: v.now, total: v.rostered });
      return formatPence(v.pence);
    },
    note: (f: AreaFigure) => {
      if (f.missing === "chooseProperty") return t("chooseProperty");
      const v = f.value;
      if (v && typeof v === "object" && "pence" in v)
        return v.budgetPence === null
          ? t("noBudget")
          : t("budget", { amount: formatPence(v.budgetPence) });
      return t.has(`notes.${f.key}`) ? t(`notes.${f.key}`) : undefined;
    },
  };
}

/**
 * An area's key figures (owner, 11/12/2026): three to five tiles from the Overview's own
 * loaders, for the current property scope and today. Missing figures say so in words.
 */
export async function FiguresCard({ ctx, area }: { ctx: DashCtx; area: NavGroupKey }) {
  const t = await getTranslations("areaDashboard.figures");
  const inputs = await loadAreaInputs(ctx, AREA_FIGURE_SOURCES[area] ?? []);
  const figures = areaFigures(area, inputs, {
    base: `/app/${ctx.ws.organisation.slug}`,
    today: ctx.today,
    scopeMode: ctx.scope.mode,
  });

  const { show, note } = figureWords(t);

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
        <CardDescription>{t("hint")}</CardDescription>
      </CardHeader>
      <CardContent>
        {figures.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("none")}</p>
        ) : (
          <ul
            aria-label={t("title")}
            className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5"
          >
            {figures.map((f) => {
              const tile = (
                <StatTile
                  icon={ICON[f.key]}
                  tone="area"
                  label={t(`labels.${f.key}`)}
                  value={show(f)}
                  unavailable={
                    f.missing === "unavailable" ? "unavailable" : f.missing ? "noData" : undefined
                  }
                  footnote={note(f)}
                  className="h-full"
                />
              );
              return (
                <li key={f.key} className="min-w-0">
                  {f.href ? (
                    <Link
                      href={f.href}
                      className="border-border hover:bg-surface-muted block h-full rounded-lg border transition-colors"
                    >
                      {tile}
                    </Link>
                  ) : (
                    <div className="border-border h-full rounded-lg border">{tile}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
