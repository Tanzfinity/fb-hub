import type { PermissionKey } from "./permissions";

/**
 * The modules step of the "Getting started" card. A business with nothing granted cannot
 * switch modules on yet, so the step asks it to agree its plan with Taventra Hub instead.
 */
export function modulesSetupStep(counts: { granted: number; enabled: number }): {
  label: "setupPlan" | "setupModules";
  done: boolean;
} {
  if (counts.enabled > 0) return { label: "setupModules", done: true };
  return { label: counts.granted > 0 ? "setupModules" : "setupPlan", done: false };
}

/** What `public.setup_progress()` returns: one "has the first one been made" flag per step. */
export type SetupProgress = Record<string, boolean> | null;

/**
 * One step per switched-on module (Phase A5), in this order: the first thing to make, the
 * page that makes it (under `/app/<business>/`) and the permission that page needs. The link
 * is only a shortcut; each page keeps its own checks.
 */
export const MODULE_SETUP_STEPS: { module: string; path: string; permission: PermissionKey }[] = [
  { module: "daily_operations", path: "checklists/templates/new", permission: "checklists.manage" },
  { module: "rota", path: "rota", permission: "rota.manage" },
  { module: "food_safety", path: "food-safety", permission: "food_safety.record" },
  { module: "allergens", path: "allergens/dishes", permission: "allergens.manage" },
  { module: "tasks", path: "tasks", permission: "tasks.manage" },
  { module: "handovers", path: "handovers/new", permission: "handovers.write" },
  { module: "sop_library", path: "sops/new", permission: "sops.edit" },
  { module: "stock", path: "stock/items/new", permission: "stock.manage" },
  { module: "events", path: "events/new", permission: "events.manage" },
  { module: "maintenance", path: "maintenance/equipment/new", permission: "maintenance.manage" },
  { module: "audits", path: "audits/templates/new", permission: "audits.manage" },
];

export type SetupStep = { key: string; done: boolean; path?: string; note?: DishNote };

/** Why somebody cannot add dishes: they appoint the Head Chef who can, or somebody else does. */
export type DishNote = "headChef" | "headChefElse";
export function dishNote(can: (permission: PermissionKey) => boolean): DishNote | undefined {
  if (can("allergens.manage")) return undefined;
  return can("allergens.assign") ? "headChef" : "headChefElse";
}

/** The Getting started list: the business steps, then one per switched-on module. */
export function setupSteps({
  progress,
  enabled,
  can,
  modules,
}: {
  progress: SetupProgress;
  enabled: ReadonlySet<string>;
  can: (permission: PermissionKey) => boolean;
  modules: { label: "setupPlan" | "setupModules"; done: boolean };
}): SetupStep[] {
  const done = (key: string) => progress?.[key] === true;
  const step = (
    key: string,
    isDone: boolean,
    path: string,
    permission: PermissionKey,
  ): SetupStep =>
    !isDone && can(permission) ? { key, done: isDone, path } : { key, done: isDone };
  return [
    { key: "org", done: true },
    step("locations", done("locations"), "settings/locations", "locations.manage"),
    step("team", done("team"), "settings/people", "people.manage"),
    step(modules.label, modules.done, "settings/modules", "modules.manage"),
    ...MODULE_SETUP_STEPS.filter((s) => enabled.has(s.module)).map((s) =>
      s.module === "allergens" && !done(s.module) && dishNote(can)
        ? {
            // A dish needs a Head Chef (never the owner): the step leads to appointing one.
            ...step(s.module, false, "settings/people", "allergens.assign"),
            note: dishNote(can),
          }
        : step(s.module, done(s.module), s.path, s.permission),
    ),
  ];
}
