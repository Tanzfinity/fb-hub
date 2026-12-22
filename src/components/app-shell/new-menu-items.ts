import { offersNewItem, type MenuScope } from "@/core/department-menu";
import type { PermissionKey } from "@/core/permissions";

export type NewItemKey =
  | "task"
  | "issue"
  | "fault"
  | "leave"
  | "temperature"
  | "waste"
  | "handover"
  | "briefing"
  | "event";

export type NewItem = { key: NewItemKey; href: string };

/**
 * The "+ New" menu (Phase A3): quick ways into the forms that already exist, for the modules
 * that are on and the permissions the person holds. Pure. Hiding an item is not a control:
 * each form's page checks the module and permission again.
 */
export function newItemsFor({
  modules,
  can,
  base,
  scope = null,
}: {
  modules: ReadonlySet<string>;
  can: (permission: PermissionKey) => boolean;
  base: string;
  /** Someone limited to their departments: only what suits those departments. */
  scope?: MenuScope | null;
}): NewItem[] {
  const rules: [NewItemKey, boolean, string][] = [
    ["task", modules.has("tasks"), `${base}/tasks?new=task#new-task`],
    ["issue", modules.has("incidents") && can("incidents.report"), `${base}/issues/new`],
    ["fault", modules.has("maintenance") && can("maintenance.report"), `${base}/maintenance/new`],
    ["leave", modules.has("rota"), `${base}/requests?new=leave#leave`],
    ["temperature", modules.has("food_safety") && can("food_safety.record"), `${base}/food-safety`],
    [
      "waste",
      modules.has("stock") && (can("stock.count") || can("stock.manage")),
      `${base}/stock/waste`,
    ],
    ["handover", modules.has("handovers") && can("handovers.write"), `${base}/handovers/new`],
    ["briefing", modules.has("briefings") && can("briefings.publish"), `${base}/briefings/new`],
    ["event", modules.has("events") && can("events.manage"), `${base}/events/new`],
  ];
  return rules
    .filter(([key, shown]) => shown && offersNewItem(scope, key))
    .map(([key, , href]) => ({ key, href }));
}
