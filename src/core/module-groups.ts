/**
 * The module list in Settings, grouped like the menus (owner, 29/12/2026): a module is under the
 * menu that holds its pages. `everywhere` is for a module used across the app, and for one added
 * later without a place here, so none is ever missing from the list. Pure.
 */
const GROUP_ORDER = [
  "operations",
  "fnb",
  "events",
  "rooms",
  "spa",
  "people",
  "finance",
  "safety",
  "reports",
  "everywhere",
] as const;
export type ModuleGroup = (typeof GROUP_ORDER)[number];

export const MODULE_GROUPS: Readonly<Record<string, ModuleGroup>> = {
  daily_operations: "operations",
  tasks: "operations",
  handovers: "operations",
  briefings: "operations",
  incidents: "operations",
  maintenance: "operations",
  sop_library: "operations",
  allergens: "fnb",
  stock: "fnb",
  menu_knowledge: "fnb",
  events: "events",
  housekeeping: "rooms",
  pms: "rooms",
  spa: "spa",
  staff: "people",
  rota: "people",
  time_attendance: "people",
  hr_pay: "people",
  finance: "finance",
  food_safety: "safety",
  audits: "safety",
  regulatory_intelligence: "safety",
  reporting: "reports",
  assistant: "everywhere",
};

export function groupModules<M extends { key: string }>(
  modules: readonly M[],
): { group: ModuleGroup; modules: M[] }[] {
  const of = (key: string): ModuleGroup =>
    Object.hasOwn(MODULE_GROUPS, key) ? MODULE_GROUPS[key] : "everywhere";
  return GROUP_ORDER.map((group) => ({
    group,
    modules: modules.filter((m) => of(m.key) === group),
  })).filter((g) => g.modules.length > 0);
}
