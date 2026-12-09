import type { ModuleKey } from "@/core/modules";
import type { PermissionKey } from "@/core/permissions";

/**
 * The staff home's cards (workspace level "staff") as plain data: each card's module and
 * permission gate, its default order and width. The home shows only the cards that pass, then
 * the person's own layout (or the business's template) reorders or hides them. Pure, so the
 * gates are tested without a database; every card's query also runs under the person's RLS.
 */

export const STAFF_CARD_KEYS = [
  "report_issue",
  "clock",
  "next_shifts",
  "briefings",
  "my_tasks",
  "my_requests",
  "checks",
  "procedures",
  "my_reports",
  "waiting",
] as const;
export type StaffCardKey = (typeof STAFF_CARD_KEYS)[number];

type Gate = { modules: readonly ModuleKey[]; anyOf?: readonly PermissionKey[] };

const GATES: Record<StaffCardKey, Gate> = {
  report_issue: { modules: ["incidents"], anyOf: ["incidents.report"] },
  clock: { modules: ["time_attendance"], anyOf: ["time.clock"] },
  next_shifts: { modules: ["rota"] },
  briefings: { modules: ["briefings"] },
  my_tasks: { modules: ["tasks"] },
  // Own leave and unavailability requests: every member on the rota (the Requests page).
  my_requests: { modules: ["rota"] },
  checks: { modules: ["daily_operations"] },
  procedures: { modules: ["sop_library"] },
  my_reports: { modules: ["incidents"] },
  // The Action Centre is core.
  waiting: { modules: [] },
};

/** Cards that take the full width from 640 px (the rest sit two to a row). */
export const WIDE_STAFF_CARDS: ReadonlySet<StaffCardKey> = new Set([
  "report_issue",
  "next_shifts",
  "briefings",
  "waiting",
]);

export type StaffCardSubject = {
  enabledModules: ReadonlySet<string>;
  permissions: ReadonlySet<string>;
};

export function staffCardAllowed(who: StaffCardSubject, key: StaffCardKey): boolean {
  const g = GATES[key];
  return (
    g.modules.every((m) => who.enabledModules.has(m)) &&
    (!g.anyOf || g.anyOf.some((p) => who.permissions.has(p)))
  );
}

/** The cards this person may have on their home, in the default order. */
export function staffCards(who: StaffCardSubject): { key: StaffCardKey }[] {
  return STAFF_CARD_KEYS.filter((k) => staffCardAllowed(who, k)).map((key) => ({ key }));
}
