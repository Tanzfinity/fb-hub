export type ModuleKey =
  | "checklists"
  | "temperatures"
  | "tasks"
  | "handovers"
  | "procedures"
  | "team"
  | "issues"
  | "briefings"
  | "alerts"
  | "rota"
  | "time"
  | "pay"
  | "allergens"
  | "foodSafety"
  | "maintenance"
  | "audits"
  | "stock"
  | "events"
  | "assistant"
  | "reports";

export type ModuleGroupId = "shift" | "safety" | "people" | "property" | "knowhow";

/** The twenty modules, grouped by the job they do. Order here is the display order (rows 01-20). */
export const MODULE_GROUPS: readonly { id: ModuleGroupId; modules: readonly ModuleKey[] }[] = [
  {
    id: "shift",
    modules: ["checklists", "tasks", "briefings", "handovers", "issues", "alerts"],
  },
  { id: "safety", modules: ["temperatures", "foodSafety", "allergens", "audits"] },
  { id: "people", modules: ["rota", "time", "pay", "team"] },
  { id: "property", modules: ["maintenance", "stock", "events"] },
  { id: "knowhow", modules: ["procedures", "assistant", "reports"] },
];
