import type { PermissionKey } from "@/core/permissions";
import type { NavItem } from "./nav-link";

/**
 * The main navigation as plain data: which pages a person sees (from enabled
 * modules and permissions) and how they are grouped in the menu (spec §4 of the
 * navy redesign). Pure, so the sidebar, the jump box, the More page and tests share it.
 * Hiding links is a convenience; server code and RLS enforce access.
 */

export type NavGroupKey = "briefing" | "operations" | "people" | "fnb" | "rooms" | "safety";
/** "single": a page of its own after the groups (Tasks, Approvals, Reports). */
export type NavPlacement = "pinned" | NavGroupKey | "single" | "footer";
export type PlacedItem = NavItem & { placement: NavPlacement; external?: boolean };
export type NavEntry =
  | { kind: "link"; key: NavGroupKey; item: NavItem }
  | { kind: "group"; key: NavGroupKey; label: string; icon: string; items: NavItem[] };
export type NavModel = {
  pinned: NavItem[];
  entries: NavEntry[];
  singles: NavItem[];
  footer: NavItem[];
};

export const NAV_GROUPS: readonly NavGroupKey[] = [
  "briefing",
  "operations",
  "people",
  "fnb",
  "rooms",
  "safety",
];

const GROUP_ICONS: Record<NavGroupKey, string> = {
  briefing: "briefing",
  operations: "operations",
  people: "people",
  fnb: "fnb",
  rooms: "rooms",
  safety: "safety",
};

const under = (pathname: string, prefix: string) =>
  pathname === prefix || pathname.startsWith(`${prefix}/`);

export function isNavItemActive(item: NavItem, pathname: string) {
  if (item.exclude?.some((p) => under(pathname, p))) return false;
  if (item.exact) return pathname === item.href;
  return [item.href, ...(item.match ?? [])].some((p) => under(pathname, p));
}

export function navItemsFor(input: {
  base: string;
  modules: ReadonlySet<string>;
  can: (p: PermissionKey) => boolean;
  frontline: boolean;
  approver: boolean;
  approvalsBadge?: number;
  seeSettings: boolean;
  /** The person has at least one department page to open (hasDepartmentPages). */
  departments?: boolean;
  /** The Reports hub has at least one report for the person (reportCatalogue). */
  reports?: boolean;
  t: (key: string) => string;
}): PlacedItem[] {
  const { base, modules: m, can, t } = input;
  const items: PlacedItem[] = [];
  const add = (placement: NavPlacement, item: NavItem, external?: boolean) =>
    items.push(external ? { ...item, placement, external } : { ...item, placement });

  // Always at the top.
  add("pinned", { href: base, label: t("overview"), icon: "overview", exact: true });

  // Briefing
  // Briefings first: it is the page the phone bar's Briefing tab opens, so the group's first
  // page and that tab always agree.
  if (m.has("briefings"))
    add("briefing", { href: `${base}/briefings`, label: t("briefings"), icon: "briefings" });
  // Today: one property's day on one screen, for people who run a shift.
  if (!input.frontline)
    add("briefing", { href: `${base}/today`, label: t("today"), icon: "today" });
  if (
    m.has("assistant") &&
    (can("assistant.ask") || can("assistant.copilot") || can("assistant.manage"))
  )
    add("briefing", {
      href: `${base}/assistant`,
      label: t("managerAssistant"),
      icon: "assistant",
    });

  // Operations
  if (m.has("daily_operations"))
    add("operations", { href: `${base}/checklists`, label: t("checklists"), icon: "checklists" });
  if (m.has("handovers"))
    add("operations", { href: `${base}/handovers`, label: t("handovers"), icon: "handovers" });
  if (m.has("incidents"))
    add("operations", {
      href: `${base}/issues`,
      label: t("issues"),
      icon: "issues",
    });
  // The Action Centre is core: always there.
  add("operations", { href: `${base}/actions`, label: t("actions"), icon: "actions" });
  // One workspace page per department the person can open (core: no module).
  if (input.departments)
    add("operations", {
      href: `${base}/departments`,
      label: t("departments"),
      icon: "departments",
    });
  if (m.has("sop_library"))
    add("operations", {
      href: `${base}/sops`,
      label: t("sops"),
      icon: "sops",
    });

  // People
  if (m.has("rota"))
    add("people", {
      href: `${base}/rota`,
      label: t("rota"),
      icon: "rota",
      exclude: [`${base}/rota/timesheets`, `${base}/rota/clocking`],
    });
  // Everyone on the rota asks for leave and sets unavailability on their own requests page.
  if (m.has("rota"))
    add("people", { href: `${base}/requests`, label: t("requests"), icon: "requests" });
  if (m.has("time_attendance") && can("time.clock"))
    add("people", { href: `${base}/clock`, label: t("clock"), icon: "clock" });
  if (m.has("time_attendance") && can("time.manage"))
    add("people", {
      href: `${base}/rota/timesheets`,
      label: t("timesheets"),
      icon: "timesheets",
      match: [`${base}/rota/clocking`],
    });
  if (m.has("staff"))
    add("people", {
      href: `${base}/staff`,
      label: t("staff"),
      icon: "staff",
    });

  // F&B
  if (m.has("allergens"))
    add("fnb", {
      href: `${base}/allergens`,
      label: t("allergens"),
      icon: "allergens",
    });
  if (m.has("stock") && (can("stock.count") || can("stock.manage")))
    add("fnb", {
      href: `${base}/stock`,
      label: t("stock"),
      icon: "stock",
    });
  // Every member of a business with Events on: people with no events permission only see the
  // function sheets shared with them (the list is filtered by the database).
  if (m.has("events"))
    add("fnb", {
      href: `${base}/events`,
      label: t("events"),
      icon: "events",
    });

  // Rooms
  if (
    m.has("housekeeping") &&
    (can("housekeeping.view") ||
      can("housekeeping.clean") ||
      can("housekeeping.inspect") ||
      can("housekeeping.manage"))
  )
    add("rooms", {
      href: `${base}/housekeeping`,
      label: t("housekeeping"),
      icon: "housekeeping",
    });
  if (m.has("maintenance"))
    add("rooms", {
      href: `${base}/maintenance`,
      label: t("maintenance"),
      icon: "maintenance",
    });

  // Safety & Compliance
  if (m.has("food_safety"))
    add("safety", {
      href: `${base}/food-safety`,
      label: t("foodSafety"),
      icon: "foodSafety",
    });
  if (m.has("audits") && (can("audits.conduct") || can("audits.manage")))
    add("safety", {
      href: `${base}/audits`,
      label: t("audits"),
      icon: "audits",
    });

  // Single pages after the groups
  if (m.has("tasks")) add("single", { href: `${base}/tasks`, label: t("tasks"), icon: "tasks" });
  if (input.approver)
    add("single", {
      href: `${base}/approvals`,
      label: t("approvals"),
      icon: "approvals",
      badge: input.approvalsBadge || undefined,
      // Without a fixed count, the layout's count fills it in once it arrives.
      ...(input.approvalsBadge === undefined ? { liveBadge: "approvals" as const } : {}),
    });
  if (input.reports ?? (m.has("reporting") && can("reports.view")))
    add("single", {
      href: `${base}/reports`,
      label: t("reports"),
      icon: "reports",
    });

  // At the foot
  if (can("locations.manage"))
    add("footer", {
      href: `${base}/settings/locations`,
      label: t("properties"),
      icon: "properties",
    });
  if (input.seeSettings)
    add("footer", {
      href: `${base}/settings`,
      label: t("settings"),
      icon: "settings",
      exclude: [`${base}/settings/locations`],
    });
  add("footer", { href: "/help", label: t("help"), icon: "help" }, true);

  return items;
}

function strip(item: PlacedItem): NavItem {
  const copy: Partial<PlacedItem> = { ...item };
  delete copy.placement;
  return copy as NavItem;
}

/**
 * Overview, then the groups in a fixed order (empty groups left out, one-page groups
 * become plain links), then the single pages, then the foot.
 */
export function shapeNav(items: PlacedItem[], groupLabels: Record<NavGroupKey, string>): NavModel {
  const entries: NavEntry[] = [];
  for (const key of NAV_GROUPS) {
    const inGroup = items.filter((i) => i.placement === key).map(strip);
    if (inGroup.length === 1) entries.push({ kind: "link", key, item: inGroup[0] });
    else if (inGroup.length > 1)
      entries.push({
        kind: "group",
        key,
        label: groupLabels[key],
        icon: GROUP_ICONS[key],
        items: inGroup,
      });
  }
  return {
    pinned: items.filter((i) => i.placement === "pinned").map(strip),
    entries,
    singles: items.filter((i) => i.placement === "single").map(strip),
    footer: items.filter((i) => i.placement === "footer").map(strip),
  };
}

/** The group holding the current page, if that page sits inside a group. */
export function activeGroup(model: NavModel, pathname: string): NavGroupKey | null {
  for (const entry of model.entries)
    if (entry.kind === "group" && entry.items.some((i) => isNavItemActive(i, pathname)))
      return entry.key;
  return null;
}

/** One flat list in sidebar order; external pages (Help) only when asked for. */
export function flattenNav(model: NavModel, opts?: { includeExternal?: boolean }): NavItem[] {
  const all = [
    ...model.pinned,
    ...model.entries.flatMap((e) => (e.kind === "link" ? [e.item] : e.items)),
    ...model.singles,
    ...model.footer,
  ];
  return opts?.includeExternal ? all : all.filter((i) => !i.external);
}
