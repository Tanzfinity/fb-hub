import type { ModuleKey } from "@/core/modules";
import type { PermissionKey } from "@/core/permissions";
import type { LayoutDoc } from "@/core/workspace-prefs-core";

/**
 * The staff home's cards (workspace level "staff") as plain data: each card's module and
 * permission gate, its default order and width. The home shows only the cards that pass, then
 * the person's own layout (or the business's template) reorders or hides them. Pure, so the
 * gates are tested without a database; every card's query also runs under the person's RLS.
 */

export const STAFF_CARD_KEYS = [
  // The phone app's Today (owner approved board ST1, 18/12/2026): shown by default.
  "today_shift",
  "to_do",
  "briefings",
  "quick",
  "waiting",
  // Still available from Customise, hidden by default (they live on the Rota, Checklists and
  // Me tabs now).
  "report_issue",
  "clock",
  "next_shifts",
  "my_tasks",
  "my_requests",
  "checks",
  "procedures",
  "my_reports",
] as const;
export type StaffCardKey = (typeof STAFF_CARD_KEYS)[number];

type Gate = {
  modules: readonly ModuleKey[];
  anyOf?: readonly PermissionKey[];
  /** Shown when at least one of these gates passes (as well as the above). */
  someOf?: readonly Gate[];
};

const ISSUE: Gate = { modules: ["incidents"], anyOf: ["incidents.report"] };

const COUNT: Gate = {
  modules: ["finance"],
  anyOf: ["finance.count_till", "finance.send_bill"],
};

const GATES: Record<StaffCardKey, Gate> = {
  // Today's shift (with the clock-in button when clocking is set up).
  today_shift: { modules: ["rota"] },
  // Checklists due and my open tasks.
  to_do: { modules: [], someOf: [{ modules: ["daily_operations"] }, { modules: ["tasks"] }] },
  // Report an issue, Ask for time off, Procedures.
  quick: {
    modules: [],
    someOf: [ISSUE, { modules: ["rota"] }, { modules: ["sop_library"] }, COUNT],
  },
  report_issue: ISSUE,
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
  "today_shift",
  "to_do",
  "quick",
  "report_issue",
  "next_shifts",
  "briefings",
  "waiting",
]);

export type StaffCardSubject = {
  enabledModules: ReadonlySet<string>;
  permissions: ReadonlySet<string>;
};

function passes(who: StaffCardSubject, g: Gate): boolean {
  return (
    g.modules.every((m) => who.enabledModules.has(m)) &&
    (!g.anyOf || g.anyOf.some((p) => who.permissions.has(p))) &&
    (!g.someOf || g.someOf.some((x) => passes(who, x)))
  );
}

export function staffCardAllowed(who: StaffCardSubject, key: StaffCardKey): boolean {
  return passes(who, GATES[key]);
}

/** The cards this person may have on their home, in the default order. */
export function staffCards(who: StaffCardSubject): { key: StaffCardKey }[] {
  return STAFF_CARD_KEYS.filter((k) => staffCardAllowed(who, k)).map((key) => ({ key }));
}

/** Cards kept off Today unless the person (or the business's template) adds them back. */
const DEFAULT_HIDDEN: readonly StaffCardKey[] = [
  "report_issue",
  "clock",
  "next_shifts",
  "my_tasks",
  "my_requests",
  "checks",
  "procedures",
  "my_reports",
];

/**
 * The layout Today starts from: the business's template when it has one, otherwise the minimal
 * phone Today (today's shift, to do now, the briefing, quick buttons, what is waiting). The clock
 * card stays when there is no rota, since today's shift is where the clock button lives.
 */
export function staffDefaultLayout<T extends { doc: LayoutDoc | null }>(
  allowed: { key: string }[],
  template: T,
): T {
  const doc = template.doc;
  if (doc && ((doc.order?.length ?? 0) > 0 || (doc.hidden?.length ?? 0) > 0)) return template;
  const hasShift = allowed.some((c) => c.key === "today_shift");
  return {
    ...template,
    doc: { order: [], hidden: DEFAULT_HIDDEN.filter((k) => hasShift || k !== "clock") },
  };
}
