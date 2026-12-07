import type { ModuleKey } from "./modules";

/**
 * Dashboard widget catalogue. Mirrors the CHECK constraint on
 * organisations.dashboard_widgets — add keys in both places together.
 * `module` is the module that powers the widget (null = Core Platform).
 */
export const WIDGETS = {
  action_centre: { module: null },
  getting_started: { module: null },
  departments: { module: null },
  todays_checks: { module: "daily_operations" },
  cleaning: { module: "food_safety" },
  handovers: { module: "handovers" },
  allergen_changes: { module: "allergens" },
  maintenance: { module: "maintenance" },
  events: { module: "events" },
  audits: { module: "audits" },
  location_comparison: { module: "reporting" },
} as const satisfies Record<string, { module: ModuleKey | null }>;

export type WidgetKey = keyof typeof WIDGETS;

export const WIDGET_KEYS = Object.keys(WIDGETS) as WidgetKey[];

export function isWidgetKey(value: string): value is WidgetKey {
  return value in WIDGETS;
}

/** Recommended widgets for a set of business types, from business_templates rows. */
export function recommendedWidgets(
  businessTypes: string[],
  templates: { business_type: string; dashboard_widgets: unknown; sort_order: number }[],
): WidgetKey[] {
  const types = businessTypes.length > 0 ? businessTypes : ["other"];
  const seen = new Map<WidgetKey, number>();
  for (const tpl of templates) {
    if (!types.includes(tpl.business_type) || !Array.isArray(tpl.dashboard_widgets)) continue;
    tpl.dashboard_widgets.forEach((w, i) => {
      if (typeof w !== "string" || !isWidgetKey(w)) return;
      const rank = tpl.sort_order * 100 + i;
      if (!seen.has(w) || rank < seen.get(w)!) seen.set(w, rank);
    });
  }
  const rest = [...seen.entries()]
    .filter(([w]) => w !== "action_centre" && w !== "getting_started")
    .sort((a, b) => a[1] - b[1])
    .map(([w]) => w);
  return ["action_centre", "getting_started", ...rest];
}

/**
 * The switches Settings → Dashboard offers: the extra cards under the overview. Every other
 * card shows automatically when its module and permission allow.
 */
export const LISTED_WIDGETS = [
  "action_centre",
  "getting_started",
  "handovers",
  "allergen_changes",
] as const satisfies readonly WidgetKey[];

/**
 * The saved widget list after the settings form: listed keys follow the form, every other
 * saved key is kept (a later plan still reads them). Catalogue order, Action Centre first.
 */
export function mergeWidgetSelection(
  saved: readonly string[],
  selected: readonly string[],
  listed: readonly WidgetKey[],
): WidgetKey[] {
  const keep = new Set(saved);
  const chosen = new Set(selected);
  return WIDGET_KEYS.filter(
    (w) => w === "action_centre" || (listed.includes(w) ? chosen.has(w) : keep.has(w)),
  );
}
