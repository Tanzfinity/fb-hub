/**
 * What someone who runs departments (and nothing wider) finds in the menu, the search, More, the
 * area tiles and "+ New": the pages that fit the kinds of their departments, plus the shared
 * pages every department uses. Several departments give the union; a kind without its own list
 * (management, other, or one added later) gets the shared pages only. Pure.
 *
 * This is presentation, not a control: each page is still offered only when its module and
 * permission allow, and an address typed by hand still meets the page's own checks and RLS.
 */
import type { SearchKind } from "./search";

export type MenuScope = {
  /** Kinds (departments.kind) of the person's departments. */
  kinds: readonly string[];
  /** One of their departments runs a spa (spa_settings.department_id, never its name). */
  spa: boolean;
};

/** Addresses under the workspace ("" is the home) that suit every department. */
export const SHARED_PAGES: readonly string[] = [
  "",
  "/inbox",
  "/briefings",
  "/assistant",
  "/checklists",
  "/handovers",
  "/tasks",
  "/issues",
  "/actions",
  "/approvals",
  "/sops",
  "/rota",
  "/requests",
  "/approvals/requests",
  "/rota/leave",
  "/clock",
  "/rota/timesheets",
  "/rota/week-plan",
  "/rota/planning",
  "/rota/absence",
  "/rota/notice",
  "/rota/people",
  "/staff",
  "/staff/goals",
  "/staff/surveys",
  "/staff/skills",
  "/staff/competency",
  "/staff/new-starters",
  "/staff/onboarding",
  "/staff/joiners-leavers",
  "/staff/documents",
  "/staff/hr-setup",
  "/staff/cases",
  "/staff/hiring",
  "/staff/hr-plan",
  "/staff/hr-plan/changes",
  "/reports",
  // For whoever was asked to fill in their department's part.
  "/finance/budgets",
  // A bar or restaurant team that counts its own till.
  "/finance/count",
  // A kitchen or bar that photographs its bills.
  "/finance/send-bill",
];

const KIND_PAGES: Readonly<Record<string, readonly string[]>> = {
  kitchen: [
    "/kitchen",
    "/food-safety",
    "/food-safety/haccp",
    "/food-safety/suppliers",
    "/allergens",
    "/stock",
    "/stock/suppliers",
    "/stock/order",
    "/events",
    "/audits",
    "/kitchen/prep",
    "/eighty-six",
    "/stock/costing",
    "/stock/deliveries",
    "/stock/stocktakes",
    "/stock/waste",
    "/allergens/check",
    "/allergens/menus",
    "/food-safety/cleaning",
    "/food-safety/deliveries",
    "/food-safety/records",
    "/audits/actions",
    "/events/tasks",
  ],
  foh: [
    "/restaurant",
    "/bar/refusals",
    "/allergens",
    "/events",
    "/eighty-six",
    "/allergens/check",
    "/allergens/menus",
    "/events/tasks",
  ],
  bar: [
    "/bar",
    "/bar/refusals",
    "/stock",
    "/stock/suppliers",
    "/stock/order",
    "/allergens",
    "/events",
    "/eighty-six",
    "/stock/deliveries",
    "/stock/stocktakes",
    "/stock/waste",
    "/allergens/check",
    "/allergens/menus",
    "/events/tasks",
  ],
  housekeeping: [
    "/housekeeping",
    "/housekeeping/lost",
    "/housekeeping/assign",
    "/housekeeping/setup",
    "/maintenance",
    "/maintenance/equipment",
  ],
  reception: [
    "/housekeeping",
    "/housekeeping/lost",
    "/events",
    "/events/calendar",
    "/events/enquiries",
    "/events/invoices",
    "/events/tasks",
    "/events/rooms",
    "/events/settings",
  ],
  maintenance: ["/maintenance", "/maintenance/equipment"],
  events: [
    "/events",
    "/allergens",
    "/events/calendar",
    "/events/enquiries",
    "/events/invoices",
    "/events/tasks",
    "/events/rooms",
    "/events/settings",
  ],
};

const SPA_PAGES: readonly string[] = [
  "/spa",
  "/spa/diary",
  "/spa/my-day",
  "/spa/treatments",
  "/spa/setup",
  "/spa/bookings",
  "/spa/waitlist",
  "/spa/packages",
  "/spa/vouchers",
];

const kindPages = (kind: string): readonly string[] =>
  Object.hasOwn(KIND_PAGES, kind) ? KIND_PAGES[kind] : [];

/** Every address under the workspace that the scope's menu may list. */
export function menuPagesFor(scope: MenuScope, departmentCount = 1): ReadonlySet<string> {
  return new Set([
    ...SHARED_PAGES,
    // The list of departments is only useful to someone with more than one.
    ...(departmentCount > 1 ? ["/departments"] : []),
    ...scope.kinds.flatMap(kindPages),
    ...(scope.spa ? SPA_PAGES : []),
  ]);
}

/** The page each kind of search result belongs to; kinds not listed here suit every department. */
const SEARCH_PAGE: Partial<Record<SearchKind, string>> = {
  events: "/events",
  maintenance: "/maintenance",
  stock_items: "/stock",
  suppliers: "/stock/suppliers",
  audits: "/audits",
  treatments: "/spa",
  rooms: "/housekeeping",
  licences: "/regulatory",
};

/** Whether the search shows this kind of record; no scope (null) means every kind. */
export function searchesKind(scope: MenuScope | null, kind: SearchKind): boolean {
  if (!scope) return true;
  const page = SEARCH_PAGE[kind];
  return page === undefined || menuPagesFor(scope).has(page);
}

/** The page each "+ New" item belongs to; items not listed here suit every department. */
const NEW_ITEM_PAGE: Readonly<Record<string, string>> = {
  temperature: "/food-safety",
  waste: "/stock",
  event: "/events",
};

/** Whether "+ New" offers this item; no scope (null) means every item. */
export function offersNewItem(scope: MenuScope | null, key: string): boolean {
  if (!scope) return true;
  const page = NEW_ITEM_PAGE[key];
  return page === undefined || menuPagesFor(scope).has(page);
}
