import type { ModuleKey } from "@/core/modules";
import type { PermissionKey } from "@/core/permissions";

/**
 * The department home: shared cards chosen by the department's kind (departments.kind), or the
 * spa's own set when the department runs a spa (spa_settings.department_id, never its name).
 * Nothing here lists departments: any department the business adds gets a page, and a kind
 * without its own set (or a kind added later) gets the generic set. Each card has a module and
 * permission gate; the person's layout (or the business's template for that kind) can then
 * reorder or hide them. Pure, so it is tested without a database; every card reads its rows
 * under the person's own RLS.
 *
 * Department leads must never see another department's figures (owner, 10/12/2026). Records with
 * no department (covers, stock, 86, refusals, food safety, maintenance, hotel figures) are only
 * offered to the kinds that work from them, and say "Whole property" (plan 2026-12-22).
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
  "covers",
  "eighty_six",
  "refusals",
  "prep",
  "faults",
  "lost_property",
  "arrivals",
  "handovers",
  "jobs",
  "services",
  "events_upcoming",
  "spa_arrivals",
  "spa_gaps",
  "spa_waitlist",
  "spa_clashes",
  "spa_charges",
] as const;
export type DepartmentCardKey = (typeof DEPARTMENT_CARD_KEYS)[number];

type Gate = { modules: readonly ModuleKey[]; anyOf?: readonly PermissionKey[] };

const HOUSEKEEPING: Gate = {
  modules: ["housekeeping"],
  anyOf: ["housekeeping.view", "housekeeping.clean", "housekeeping.inspect", "housekeeping.manage"],
};
const ROTA: Gate = { modules: ["rota"], anyOf: ["rota.view", "rota.manage"] };
const SPA: Gate = {
  modules: ["spa"],
  anyOf: ["spa.view", "spa.book", "spa.manage", "spa.consult"],
};

/** A list means any one of its gates is enough. */
const GATES: Record<DepartmentCardKey, Gate | readonly Gate[]> = {
  manage: { modules: [] },
  on_shift: ROTA,
  tasks: { modules: ["tasks"] },
  briefings: { modules: ["briefings"] },
  issues: { modules: ["incidents"] },
  rooms: HOUSEKEEPING,
  food_safety: { modules: ["food_safety"] },
  allergens: { modules: ["allergens"] },
  stock: { modules: ["stock"], anyOf: ["stock.count", "stock.manage"] },
  events: { modules: ["events"] },
  procedures: { modules: ["sop_library"] },
  // As public.rota_covers() allows.
  covers: [ROTA, { modules: ["events"], anyOf: ["events.view", "events.manage"] }],
  eighty_six: { modules: ["daily_operations"] },
  refusals: {
    modules: ["daily_operations"],
    anyOf: ["fnb.refusals_record", "fnb.refusals_view"],
  },
  prep: { modules: ["daily_operations"], anyOf: ["fnb.prep", "fnb.prep_manage"] },
  faults: { modules: ["maintenance"] },
  lost_property: HOUSEKEEPING,
  arrivals: { modules: ["pms"], anyOf: ["pms.view", "pms.manage"] },
  handovers: { modules: ["handovers"] },
  jobs: { modules: ["maintenance"] },
  services: { modules: ["maintenance"] },
  events_upcoming: { modules: ["events"] },
  spa_arrivals: SPA,
  spa_gaps: SPA,
  spa_waitlist: { modules: ["spa"], anyOf: ["spa.view", "spa.book", "spa.manage"] },
  spa_clashes: SPA,
  spa_charges: { modules: ["spa"], anyOf: ["spa.book"] },
};

/** The generic set: any kind without its own (other, management, and kinds added later). */
export const GENERIC_CARDS: readonly DepartmentCardKey[] = [
  "tasks",
  "briefings",
  "issues",
  "procedures",
];

/**
 * Kinds with a set of their own, in the order the page shows them by default. "On shift" is only
 * in the spa's set: everywhere else the first panel is already today's rota.
 */
const KIND_CARDS: Record<string, readonly DepartmentCardKey[]> = {
  kitchen: [
    "prep",
    "food_safety",
    "allergens",
    "eighty_six",
    "stock",
    "tasks",
    "issues",
    "briefings",
    "procedures",
  ],
  foh: [
    "covers",
    "events",
    "briefings",
    "eighty_six",
    "allergens",
    "tasks",
    "issues",
    "procedures",
  ],
  bar: [
    "stock",
    "eighty_six",
    "refusals",
    "tasks",
    "issues",
    "briefings",
    "allergens",
    "procedures",
  ],
  housekeeping: ["rooms", "faults", "lost_property", "tasks", "issues", "briefings", "procedures"],
  maintenance: ["jobs", "services", "tasks", "issues", "briefings", "procedures"],
  reception: [
    "arrivals",
    "rooms",
    "handovers",
    "events",
    "tasks",
    "issues",
    "briefings",
    "procedures",
  ],
  events: ["events", "events_upcoming", "tasks", "briefings", "allergens", "issues", "procedures"],
};

const SPA_CARDS: readonly DepartmentCardKey[] = [
  "spa_arrivals",
  "spa_gaps",
  "spa_waitlist",
  "spa_clashes",
  "spa_charges",
  "on_shift",
  "tasks",
  "briefings",
  "issues",
  "procedures",
];

/** Cards that cannot be hidden on a department page (the manager's controls). */
export const DEPARTMENT_MANDATORY: readonly DepartmentCardKey[] = ["manage"];

export function cardsForKind(kind: string, spa = false): readonly DepartmentCardKey[] {
  if (spa) return SPA_CARDS;
  return Object.hasOwn(KIND_CARDS, kind) ? KIND_CARDS[kind] : GENERIC_CARDS;
}

export type DepartmentCardSubject = {
  enabledModules: ReadonlySet<string>;
  permissions: ReadonlySet<string>;
};

const passes = (who: DepartmentCardSubject, g: Gate) =>
  g.modules.every((m) => who.enabledModules.has(m)) &&
  (!g.anyOf || g.anyOf.some((p) => who.permissions.has(p)));

/** Whether the person may have this card: its module on and one of its permissions held. */
export function cardAllowed(key: DepartmentCardKey, who: DepartmentCardSubject): boolean {
  return [GATES[key]].flat().some((g) => passes(who, g as Gate));
}

/**
 * The cards a person may have on one department's page: the kind's (or the spa's) set, each
 * passing its gate, then the manage links for people who run the department.
 */
export function departmentCards(
  kind: string,
  who: DepartmentCardSubject,
  manages: boolean,
  spa = false,
  /** The department has fridges or other checked equipment of its own. */
  equipment = false,
): { key: DepartmentCardKey }[] {
  const own = cardsForKind(kind, spa);
  const keys: DepartmentCardKey[] = [
    ...own,
    ...(equipment && !own.includes("food_safety") ? (["food_safety"] as const) : []),
    ...(manages ? (["manage"] as const) : []),
  ];
  return keys.filter((key) => cardAllowed(key, who)).map((key) => ({ key }));
}

export type QuickButton = { key: string; path: string };

/** At most this many, so the head stays short and the first panel is in view on a phone. */
const MAX_BUTTONS = 3;

/**
 * The buttons in the page's head: the first tasks of the kind (or of the spa), each only where
 * the page it opens allows the person in. Paths are under the workspace.
 */
export function quickButtons(
  kind: string,
  who: DepartmentCardSubject,
  deptId: string,
  day: string,
  spa = false,
): QuickButton[] {
  const may = (module: ModuleKey, ...anyOf: PermissionKey[]) =>
    passes(who, { modules: [module], ...(anyOf.length ? { anyOf } : {}) });
  const button = (ok: boolean, key: string, path: string) => (ok ? [{ key, path }] : []);
  const rotaPath = `/rota?dept=${deptId}`;
  const rota = button(passes(who, ROTA), "rota", rotaPath);
  const kinds: Record<string, () => QuickButton[]> = {
    spa: () => [
      ...button(may("spa", "spa.book"), "newBooking", "/spa/diary#spa-book"),
      ...button(passes(who, SPA), "fullDiary", "/spa/diary"),
      ...rota,
    ],
    foh: () => [
      ...button(passes(who, ROTA), "fullRota", rotaPath),
      // The day view is where a manager changes today's shifts; the week is one button away.
      ...button(
        may("rota", "rota.manage"),
        "editRota",
        `/rota?${new URLSearchParams({ view: "day", day, dept: deptId })}`,
      ),
    ],
    kitchen: () => [
      ...button(
        may("daily_operations", "fnb.prep", "fnb.prep_manage"),
        "prepList",
        "/kitchen/prep",
      ),
      ...button(may("food_safety", "food_safety.record"), "temperatures", "/food-safety"),
      ...rota,
    ],
    bar: () => [
      ...button(may("stock", "stock.count", "stock.manage"), "stock", "/stock"),
      ...button(may("daily_operations", "fnb.refusals_record"), "refusal", "/bar/refusals"),
      ...rota,
    ],
    housekeeping: () => [
      ...button(passes(who, HOUSEKEEPING), "roomsBoard", "/housekeeping"),
      ...button(
        may("housekeeping", "housekeeping.clean", "housekeeping.inspect", "housekeeping.manage"),
        "lostItem",
        "/housekeeping/lost/new",
      ),
      ...rota,
    ],
    reception: () => [
      ...button(may("handovers", "handovers.write"), "handover", "/handovers/new"),
      ...button(passes(who, HOUSEKEEPING), "roomsBoard", "/housekeeping"),
      ...rota,
    ],
    maintenance: () => [
      ...button(may("maintenance"), "jobs", "/maintenance"),
      ...button(may("maintenance", "maintenance.report"), "reportFault", "/maintenance/new"),
      ...rota,
    ],
    events: () => [
      ...button(may("events"), "events", "/events"),
      ...button(may("events", "events.manage"), "newEvent", "/events/new"),
      ...rota,
    ],
  };
  const other = () => [
    ...rota,
    ...button(may("tasks"), "tasks", "/tasks"),
    ...button(may("briefings", "briefings.publish"), "briefing", "/briefings/new"),
  ];
  const own = spa ? kinds.spa : kind !== "spa" && Object.hasOwn(kinds, kind) ? kinds[kind] : other;
  return own().slice(0, MAX_BUTTONS);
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
