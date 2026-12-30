import { can, type Workspace } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import type { PropertyScope } from "@/core/properties";
import { canApprove } from "@/components/approvals/approvals";

/**
 * Who may see each overview figure: the module switched on and the permission held. Each
 * loader checks its gate before it queries, and the card registry uses the same gates, so
 * nothing shows that the person could not open elsewhere. RLS still decides the rows.
 */
const on = (ws: Workspace, m: Parameters<Workspace["enabledModules"]["has"]>[0]) =>
  ws.enabledModules.has(m);

export const gates = {
  /** Hotel figures (arrivals, departures, rooms). */
  pms: (ws: Workspace) => on(ws, "pms") && (can(ws, "pms.view") || can(ws, "pms.manage")),
  /** Covers forecasts are typed by rota managers. */
  covers: (ws: Workspace) => on(ws, "rota") && can(ws, "rota.manage"),
  /** Today's events, for those who run events or their function sheets. */
  events: (ws: Workspace) =>
    on(ws, "events") && (can(ws, "events.manage") || can(ws, "events.sheets")),
  shifts: (ws: Workspace) => on(ws, "rota") && can(ws, "rota.view"),
  /** The team's clocking (who is late, on a break). */
  clocking: (ws: Workspace) => on(ws, "time_attendance") && can(ws, "time.manage"),
  checksToday: (ws: Workspace) => on(ws, "daily_operations"),
  approvals: (ws: Workspace) => canApprove(ws),
  repairs: (ws: Workspace) => on(ws, "maintenance"),
  /** Labour cost needs pay access after a two-step sign-in, as the Weekly cost card. */
  labour: (ws: Workspace) =>
    on(ws, "rota") && on(ws, "hr_pay") && can(ws, "pay.manage") && twoStepOk(ws),
  /** Checks per day come from the operations report. */
  checksWeek: (ws: Workspace) =>
    on(ws, "reporting") && can(ws, "reports.view") && on(ws, "daily_operations"),
  foodSafety: (ws: Workspace) =>
    on(ws, "food_safety") && on(ws, "reporting") && can(ws, "reports.view"),
  /** The "Last week" card, as the Performance summary page. */
  lastWeek: (ws: Workspace) => on(ws, "reporting") && can(ws, "reports.view"),
  allergens: (ws: Workspace) => on(ws, "allergens"),
  /** Leave on the calendar: own leave for everyone on the rota, the team's for managers (RLS). */
  leave: (ws: Workspace) => on(ws, "rota"),
  inspectionPack: (ws: Workspace) => on(ws, "food_safety") && can(ws, "food_safety.manage"),
  tasks: (ws: Workspace) => on(ws, "tasks"),
  settings: (ws: Workspace) => can(ws, "org.manage"),
  /** The same rule as the Assistant's place in the menu. */
  assistant: (ws: Workspace) =>
    on(ws, "assistant") &&
    (can(ws, "assistant.ask") || can(ws, "assistant.copilot") || can(ws, "assistant.manage")),
  /** The Briefings page, as its menu item (the module on). */
  briefings: (ws: Workspace) => on(ws, "briefings"),
  /** The Copilot page itself: the module on and the Copilot permission (as its menu item). */
  copilot: (ws: Workspace) => on(ws, "assistant") && can(ws, "assistant.copilot"),
} as const;

/** Labour is per property: in "All properties" the tile asks for one. */
export function labourScoped(scope: Pick<PropertyScope, "mode" | "current">): boolean {
  return scope.mode === "one" && !!scope.current;
}

/**
 * Names what the overview covers ("all" or one property's id). Browser-side cards are keyed
 * on it so a property switch (a refresh that keeps browser state) starts them again.
 */
export function scopeKey(scope: Pick<PropertyScope, "mode" | "current">): string {
  return scope.mode === "all" ? "all" : `one:${scope.current?.id ?? "none"}`;
}
