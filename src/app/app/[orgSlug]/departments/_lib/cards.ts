import type { ModuleKey } from "@/core/modules";
import type { PermissionKey } from "@/core/permissions";

/**
 * Department workspace pages: one page per department, built from shared cards chosen by the
 * department's kind (departments.kind). Nothing here lists departments: any department the
 * business adds gets a page, and a kind without its own set (or a kind added later) gets the
 * generic set. Each card has a module and permission gate; the person's layout (or the
 * business's template for that kind) can then reorder or hide them. Pure, so it is tested
 * without a database; every card reads its rows under the person's own RLS.
 *
 * Department leads must never see another department's figures (owner, 10/12/2026), so a
 * department page only has cards for records tagged with a department. Checklists and
 * maintenance jobs have no department tag, so they are not offered here; people reach them
 * from their own pages.
 */

export const DEPARTMENT_CARD_KEYS = [
  "manage",
  "on_shift",
  "tasks",
  "briefings",
  "issues",
  "rooms",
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
  rooms: {
    modules: ["housekeeping"],
    anyOf: [
      "housekeeping.view",
      "housekeeping.clean",
      "housekeeping.inspect",
      "housekeeping.manage",
    ],
  },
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
  "procedures",
];

/** Kinds with a set of their own, in the order the page shows them by default. */
const KIND_CARDS: Record<string, readonly DepartmentCardKey[]> = {
  kitchen: [
    "on_shift",
    "food_safety",
    "allergens",
    "tasks",
    "stock",
    "issues",
    "briefings",
    "procedures",
  ],
  foh: ["on_shift", "briefings", "tasks", "allergens", "events", "issues", "procedures"],
  bar: ["on_shift", "stock", "tasks", "allergens", "issues", "briefings", "procedures"],
  housekeeping: ["on_shift", "rooms", "tasks", "issues", "briefings", "procedures"],
  maintenance: ["tasks", "issues", "on_shift", "procedures"],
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

/** Cards whose rows a person sees only partly unless they hold the key that manages them. */
const DEPARTMENT_TOTAL_KEY = { tasks: "tasks.manage", issues: "incidents.manage" } as const;

/**
 * Whether the tasks or issues card should show (and say it shows) only the person's own items.
 * RLS gives the whole department's rows only to holders of tasks.manage / incidents.manage;
 * everyone else sees their own, so the card is labelled "Your tasks" / "Your issues". Staff
 * always get their own items, whatever keys they hold.
 */
export function ownItemsOnly(
  card: keyof typeof DEPARTMENT_TOTAL_KEY,
  who: { workspaceLevel: string; permissions: ReadonlySet<string> },
): boolean {
  return who.workspaceLevel === "staff" || !who.permissions.has(DEPARTMENT_TOTAL_KEY[card]);
}

/** The preference and template surface for a kind's page (member_preferences.surface). */
export function departmentSurface(kind: string): string {
  const safe = /^[a-z][a-z0-9_]{0,40}$/.test(kind) ? kind : "other";
  return `page:department/${safe}`;
}
