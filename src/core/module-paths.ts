import type { ModuleKey } from "./modules";

/**
 * The modules each part of the workspace needs, by the start of its address inside the business. The longest match counts.
 * It only chooses words for a page that did not open: requireModule() on the page decides. `module-paths.test.ts` compares
 * it with the pages.
 */
const HR: ModuleKey[] = ["staff", "hr_pay"];
const MODULES_BY_PATH: Record<string, ModuleKey[]> = {
  "/allergens": ["allergens"],
  "/approvals/requests": ["rota"],
  "/assistant": ["assistant"],
  "/audits": ["audits"],
  "/bar/refusals": ["daily_operations"],
  "/briefings": ["briefings"],
  "/checklists": ["daily_operations"],
  "/clock": ["time_attendance"],
  "/eighty-six": ["daily_operations"],
  "/events": ["events"],
  "/finance": ["finance"],
  "/food-safety": ["food_safety"],
  "/handovers": ["handovers"],
  "/housekeeping": ["housekeeping"],
  "/issues": ["incidents"],
  "/issues/accidents": ["incidents", "hr_pay"],
  "/kitchen/prep": ["daily_operations"],
  "/maintenance": ["maintenance"],
  "/me/ask-hr": ["hr_pay"],
  "/me/benefits": ["hr_pay"],
  "/me/for-me": ["hr_pay"],
  "/me/interviews": ["hr_pay"],
  "/me/letters": ["hr_pay"],
  "/me/starter": ["hr_pay"],
  "/me/survey": ["hr_pay"],
  "/me/tips": ["hr_pay"],
  "/me/union-statement": ["hr_pay"],
  "/me/well-being": ["hr_pay"],
  "/regulatory": ["regulatory_intelligence"],
  "/reports/performance": ["reporting"],
  "/reports/summary": ["reporting"],
  "/requests": ["rota"],
  "/rota": ["rota"],
  "/rota/clocking": ["time_attendance"],
  "/rota/timesheets": ["time_attendance"],
  "/settings/integrations/hr": ["hr_pay"],
  "/sops": ["sop_library"],
  "/spa": ["spa"],
  "/staff": ["staff"],
  "/staff/benefits": HR,
  "/staff/cases": HR,
  "/staff/documents": HR,
  "/staff/goals": HR,
  "/staff/hiring": HR,
  "/staff/hr-log": HR,
  "/staff/hr-plan": HR,
  "/staff/hr-setup": HR,
  "/staff/pay": HR,
  "/staff/pay/sickness": [...HR, "rota"],
  "/staff/surveys": HR,
  "/staff/tips": HR,
  "/stock": ["stock"],
  "/stock/costing": ["stock", "allergens"],
  "/tasks": ["tasks"],
};
const PATHS = Object.keys(MODULES_BY_PATH).sort((a, b) => b.length - a.length);

/** `path` starts after the business ("/stock/items/…"). Empty for a page that needs no module. */
export function modulesOfPath(path: string): readonly ModuleKey[] {
  const at = PATHS.find((p) => path === p || path.startsWith(`${p}/`));
  return at ? MODULES_BY_PATH[at]! : [];
}
