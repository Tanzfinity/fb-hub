/**
 * Permission keys. Mirrors public.permissions (seeded by migrations).
 * Code checks permission keys — never role names. Add new keys here in the
 * same change as the migration that seeds them.
 */
export const PERMISSIONS = [
  "org.manage",
  "org.delete",
  "billing.manage",
  "locations.manage",
  "locations.access_all",
  "departments.access_all",
  "people.view",
  "people.manage",
  "roles.manage",
  "modules.manage",
  "audit.view",
  "checklists.complete",
  "checklists.manage",
  "actions.resolve",
  "actions.manage",
  "actions.escalations",
  "tasks.manage",
  "sops.edit",
  "sops.approve",
  "handovers.write",
  "handovers.acknowledge",
  "staff.view",
  "staff.manage",
  "staff.new_starters",
  "staff.reviews",
  "incidents.report",
  "incidents.manage",
  "briefings.publish",
  "reports.view",
  "rota.view",
  "rota.manage",
  "rota.override",
  "rota.lock",
  "takings.manage",
  "time.clock",
  "time.manage",
  "hr.view",
  "hr.approve",
  "hr.hire",
  "hr.cases",
  "pay.manage",
  "allergens.manage",
  "allergens.approve",
  "allergens.assign",
  "food_safety.record",
  "food_safety.manage",
  "maintenance.report",
  "maintenance.manage",
  "audits.conduct",
  "audits.manage",
  "stock.count",
  "stock.manage",
  "events.view",
  "events.manage",
  "events.sheets",
  "events.menu",
  "events.invoices",
  "assistant.ask",
  "assistant.copilot",
  "assistant.manage",
  "assistant.audit",
  "pms.manage",
  "pms.view",
  "integrations.manage",
  "housekeeping.view",
  "housekeeping.clean",
  "housekeeping.inspect",
  "housekeeping.manage",
  "housekeeping.occupancy",
  "housekeeping.lost_dispose",
  "spa.view",
  "spa.book",
  "spa.block",
  "spa.manage",
  "spa.consult",
  "fnb.prep",
  "fnb.prep_manage",
  "fnb.eighty_six",
  "fnb.refusals_record",
  "fnb.refusals_view",
  "regulatory.view",
  "regulatory.assess",
  "regulatory.licences",
  "regulatory.protect",
  "finance.view",
  "finance.bills",
  "finance.budget",
  "finance.approve_budget",
  "finance.manage",
  "finance.capex",
  "finance.approve_capex",
  "finance.cash",
  "finance.wage_totals",
  "finance.count_till",
  "finance.close_day",
  "finance.send_bill",
  "finance.approve_bills",
] as const;

export type PermissionKey = (typeof PERMISSIONS)[number];

/** Only somebody with full owner access can add these to a role, or give a role that has them (private.guard_wage_totals()). */
export const OWNER_ONLY_TO_GIVE: ReadonlySet<string> = new Set<PermissionKey>([
  "finance.wage_totals",
]);

export function isPermissionKey(value: string): value is PermissionKey {
  return (PERMISSIONS as readonly string[]).includes(value);
}

export const FORBIDDEN_DIGEST = "FORBIDDEN";
/** The same, for allergen records: only the Head Chef role may edit and approve them (role_save), not even the owner's. */
export const FORBIDDEN_ALLERGENS_DIGEST = "FORBIDDEN_ALLERGENS";

/** "You don't have access": an answer, not a fault. */
export const isRefusal = (digest: unknown): boolean =>
  digest === FORBIDDEN_DIGEST || digest === FORBIDDEN_ALLERGENS_DIGEST;

export class ForbiddenError extends Error {
  /** Next.js hides a server error's message from the browser but keeps its digest: src/app/error.tsx reads it. */
  readonly digest: string;
  constructor(public readonly permission: PermissionKey) {
    super(`Missing permission: ${permission}`);
    this.digest =
      permission === "allergens.manage" || permission === "allergens.approve"
        ? FORBIDDEN_ALLERGENS_DIGEST
        : FORBIDDEN_DIGEST;
    this.name = "ForbiddenError";
  }
}
