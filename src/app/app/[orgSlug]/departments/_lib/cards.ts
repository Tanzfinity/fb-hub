import type { ModuleKey } from "@/core/modules";
import type { PermissionKey } from "@/core/permissions";

/**
 * Department workspace pages: one page per department, built from shared cards chosen by the
 * department's kind (departments.kind). Nothing here lists departments: any department the
 * business adds gets a page, and a kind without its own set (or a kind added later) gets the
 * generic set. Each card has a module and permission gate; the person's layout (or the
 * business's template for that kind) can then reorder or hide them. Pure, so it is tested
 * without a database; every card reads its rows under the person's own RLS.
 */

export const DEPARTMENT_CARD_KEYS = [
  "manage",
  "on_shift",
  "tasks",
  "briefings",
  "issues",
  "checks",
  "rooms",
  "maintenance",
  "food_safety",
  "allergens",
  "stock",
  "events",
  "procedures",
] as const;
export type DepartmentCardKey = (typeof DEPARTMENT_CARD_KEYS)[number];

type Gate = { modules: readonly ModuleKey[]; anyOf?: readonly PermissionKey[] };

const GATES: Record<DepartmentCardKey, Gate> = {
  manage: { modules: [] },
  on_shift: { modules: ["rota"], anyOf: ["rota.view", "rota.manage"] },
  tasks: { modules: ["tasks"] },
  briefings: { modules: ["briefings"] },
  issues: { modules: ["incidents"] },
  checks: { modules: ["daily_operations"] },
  rooms: {
    modules: ["housekeeping"],
    anyOf: [
      "housekeeping.view",
      "housekeeping.clean",
      "housekeeping.inspect",
      "housekeeping.manage",
    ],
  },
  maintenance: { modules: ["maintenance"] },
  food_safety: { modules: ["food_safety"] },
  allergens: { modules: ["allergens"] },
  stock: { modules: ["stock"], anyOf: ["stock.count", "stock.manage"] },
  events: { modules: ["events"] },
  procedures: { modules: ["sop_library"] },
};

/** The generic set: any kind without its own (other, management, and kinds added later). */
export const GENERIC_CARDS: readonly DepartmentCardKey[] = [
  "on_shift",
  "tasks",
  "briefings",
  "issues",
  "checks",
  "maintenance",
  "procedures",
];

/** Kinds with a set of their own, in the order the page shows them by default. */
const KIND_CARDS: Record<string, readonly DepartmentCardKey[]> = {
  kitchen: [
    "on_shift",
    "checks",
    "food_safety",
    "allergens",
    "tasks",
    "stock",
    "issues",
    "briefings",
    "maintenance",
    "procedures",
  ],
  foh: ["on_shift", "briefings", "tasks", "allergens", "events", "checks", "issues", "procedures"],
  bar: ["on_shift", "stock", "checks", "tasks", "allergens", "issues", "briefings", "procedures"],
  housekeeping: [
    "on_shift",
    "rooms",
    "tasks",
    "issues",
    "maintenance",
    "checks",
    "briefings",
    "procedures",
  ],
  maintenance: ["maintenance", "tasks", "issues", "on_shift", "checks", "procedures"],
  reception: ["on_shift", "briefings", "rooms", "tasks", "events", "issues", "procedures"],
  events: ["events", "on_shift", "tasks", "briefings", "allergens", "procedures"],
};

/** Cards that cannot be hidden on a department page (the manager's controls). */
export const DEPARTMENT_MANDATORY: readonly DepartmentCardKey[] = ["manage"];

export function cardsForKind(kind: string): readonly DepartmentCardKey[] {
  return Object.hasOwn(KIND_CARDS, kind) ? KIND_CARDS[kind] : GENERIC_CARDS;
}

export type DepartmentCardSubject = {
  enabledModules: ReadonlySet<string>;
  permissions: ReadonlySet<string>;
};

/**
 * The cards a person may have on one department's page: the kind's set, each passing its
 * gate, with the manage card first for people who run the department.
 */
export function departmentCards(
  kind: string,
  who: DepartmentCardSubject,
  manages: boolean,
): { key: DepartmentCardKey }[] {
  const ok = (key: DepartmentCardKey) => {
    const g = GATES[key];
    return (
      g.modules.every((m) => who.enabledModules.has(m)) &&
      (!g.anyOf || g.anyOf.some((p) => who.permissions.has(p)))
    );
  };
  const keys: DepartmentCardKey[] = [
    ...(manages ? (["manage"] as const) : []),
    ...cardsForKind(kind),
  ];
  return keys.filter(ok).map((key) => ({ key }));
}

/** The preference and template surface for a kind's page (member_preferences.surface). */
export function departmentSurface(kind: string): string {
  const safe = /^[a-z][a-z0-9_]{0,40}$/.test(kind) ? kind : "other";
  return `page:department/${safe}`;
}
