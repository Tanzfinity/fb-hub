import type { NavGroupKey } from "@/components/app-shell/nav-model";
import type { FoodSafetyRow } from "@/modules/reporting/insights";
import type {
  ChecklistToday,
  EventToday,
  Labour,
  Loaded,
  ShiftsToday,
} from "../../_dashboard/data";
import { quickFigures } from "../../_dashboard/quick-figures";

/**
 * The key figures on an area's dashboard (owner, 11/12/2026). Pure: the card hands in the
 * results of the Overview's own request-cached loaders, each already gated by module and
 * permission, so nothing here grants access and no query is added. A figure whose loader is
 * hidden is left out; a failed read says "Unavailable"; no records says "No data" (never 0).
 */

export type FigureSource =
  | "checks"
  | "approvals"
  | "shifts"
  | "forecasts"
  | "events"
  | "allergens"
  | "foodSafety"
  | "labour";

export const AREA_FIGURE_SOURCES: Partial<Record<NavGroupKey, readonly FigureSource[]>> = {
  operations: ["checks", "approvals"],
  fnb: ["forecasts", "events", "allergens"],
  people: ["shifts", "approvals"],
  finance: ["labour"],
  safety: ["checks", "foodSafety"],
};

export type FigureInputs = Partial<{
  checks: Loaded<ChecklistToday[]>;
  approvals: Loaded<number>;
  shifts: Loaded<ShiftsToday>;
  forecasts: Loaded<{ day: string; covers: number | null }[]>;
  events: Loaded<EventToday[]>;
  allergens: Loaded<{ approved: number; total: number }>;
  foodSafety: Loaded<FoodSafetyRow[]>;
  labour: Loaded<Labour>;
}>;

export type AreaFigureKey =
  | "checksDone"
  | "checksOverdue"
  | "approvals"
  | "covers"
  | "eventsToday"
  | "eventGuests"
  | "dishesApproved"
  | "onShift"
  | "onLeave"
  | "labour"
  | "tempsOutOfRange"
  | "incidentsOpen"
  | "deliveriesRejected"
  | "cleaningMissed";

export type FigureValue =
  | number
  | { done: number; total: number }
  | { now: number; rostered: number }
  | { pence: number; budgetPence: number | null };

export type FigureMissing = "unavailable" | "noData" | "chooseProperty";

export type AreaFigure = {
  key: AreaFigureKey;
  value: FigureValue | null;
  missing: FigureMissing | null;
  href: string | null;
};

type Ctx = { base: string; today: string; scopeMode: "one" | "all" };

/**
 * One figure from one loader: left out when hidden (or not loaded), "Unavailable" when it
 * failed, otherwise `read` gives the value or null for "No data".
 */
function from<T>(
  loaded: Loaded<T> | undefined,
  key: AreaFigureKey,
  href: string,
  read: (data: T) => FigureValue | null,
): AreaFigure[] {
  if (!loaded || loaded.error === "hidden") return [];
  if (loaded.error === "failed") return [{ key, value: null, missing: "unavailable", href }];
  const value = read(loaded.data as T);
  return [{ key, value, missing: value === null ? "noData" : null, href }];
}

const sum = (rows: FoodSafetyRow[], k: keyof FoodSafetyRow) =>
  rows.length === 0 ? null : rows.reduce((n, r) => n + Number(r[k] ?? 0), 0);

export function areaFigures(area: NavGroupKey, inputs: FigureInputs, ctx: Ctx): AreaFigure[] {
  const { base } = ctx;
  const i = inputs;
  const checksDone = from(i.checks, "checksDone", `${base}/checklists`, (rows) =>
    rows.length === 0
      ? null
      : { done: rows.filter((r) => r.run_status === "completed").length, total: rows.length },
  );
  const checksOverdue = from(i.checks, "checksOverdue", `${base}/checklists`, (rows) =>
    rows.length === 0 ? null : rows.filter((r) => r.is_overdue).length,
  );
  const approvals = from(i.approvals, "approvals", `${base}/approvals`, (n) => n);

  switch (area) {
    case "operations":
      return [...checksDone, ...checksOverdue, ...approvals];
    case "fnb": {
      const covers =
        i.forecasts && i.forecasts.error !== "hidden"
          ? quickFigures({
              pms: { data: null, error: "hidden" },
              forecasts: i.forecasts,
              shifts: { data: null, error: "hidden" },
              today: ctx.today,
              scopeMode: ctx.scopeMode,
              base,
              canManagePms: false,
            })
              .filter((f) => f.key === "covers")
              .map((f): AreaFigure => ({
                key: "covers",
                value: f.value as number | null,
                missing: f.missing === "unavailable" ? "unavailable" : f.missing && "noData",
                href: f.href,
              }))
          : [];
      return [
        ...covers,
        ...from(i.events, "eventsToday", `${base}/events`, (rows) => rows.length),
        ...from(i.events, "eventGuests", `${base}/events`, (rows) =>
          rows.length === 0 ? null : rows.reduce((n, e) => n + (e.final_guests ?? e.guests), 0),
        ),
        ...from(i.allergens, "dishesApproved", `${base}/allergens`, (c) =>
          c.total === 0 ? null : { done: c.approved, total: c.total },
        ),
      ];
    }
    case "people": {
      const rota = `${base}/rota?view=day`;
      const onShift =
        i.shifts && i.shifts.error !== "hidden"
          ? quickFigures({
              pms: { data: null, error: "hidden" },
              forecasts: { data: null, error: "hidden" },
              shifts: i.shifts,
              today: ctx.today,
              scopeMode: ctx.scopeMode,
              base,
              canManagePms: false,
            })
              .filter((f) => f.key === "onShift")
              .map((f): AreaFigure => ({
                key: "onShift",
                value: f.value,
                missing: f.missing === "unavailable" ? "unavailable" : f.missing && "noData",
                href: rota,
              }))
          : [];
      return [...onShift, ...from(i.shifts, "onLeave", rota, (s) => s.onLeave.size), ...approvals];
    }
    case "finance": {
      const href = `${base}/rota/week-plan`;
      if (i.labour?.data?.kind === "chooseProperty")
        return [{ key: "labour", value: null, missing: "chooseProperty", href }];
      return from(i.labour, "labour", href, (l) =>
        l.kind === "shown" ? { pence: l.pence, budgetPence: l.budgetPence } : null,
      );
    }
    case "safety": {
      const fsHref = `${base}/food-safety`;
      return [
        ...checksOverdue,
        ...from(i.foodSafety, "tempsOutOfRange", fsHref, (r) => sum(r, "out_of_range")),
        ...from(i.foodSafety, "incidentsOpen", fsHref, (r) => sum(r, "incidents_open")),
        ...from(i.foodSafety, "deliveriesRejected", fsHref, (r) => sum(r, "deliveries_rejected")),
        ...from(i.foodSafety, "cleaningMissed", fsHref, (r) => sum(r, "cleaning_missed")),
      ];
    }
    default:
      return [];
  }
}
