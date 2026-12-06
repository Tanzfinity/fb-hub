import type { PermissionKey } from "@/core/permissions";
import type { NavItem } from "./nav-link";

/**
 * The main navigation as plain data: which pages a person sees (from enabled
 * modules and permissions) and how they are grouped by the job a manager is
 * doing. Pure, so the sidebar, the jump box, the More page and tests share it.
 * Hiding links is a convenience; server code and RLS enforce access.
 */

export type NavGroupKey = "shift" | "safety" | "people" | "property" | "knowHow" | "reports";
export type NavPlacement = "pinned" | NavGroupKey | "footer";
export type PlacedItem = NavItem & { placement: NavPlacement; external?: boolean };
export type NavEntry =
  | { kind: "link"; item: NavItem }
  | { kind: "group"; key: NavGroupKey; label: string; icon: string; items: NavItem[] };
export type NavModel = { pinned: NavItem[]; entries: NavEntry[]; footer: NavItem[] };

export const NAV_GROUPS: readonly NavGroupKey[] = [
  "shift",
  "safety",
  "people",
  "property",
  "knowHow",
  "reports",
];

const GROUP_ICONS: Record<NavGroupKey, string> = {
  shift: "shift",
  safety: "safety",
  people: "people",
  property: "property",
  knowHow: "knowHow",
  reports: "reports",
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
  t: (key: string) => string;
}): PlacedItem[] {
  const { base, modules: m, can, t } = input;
  const items: PlacedItem[] = [];
  const add = (placement: NavPlacement, item: NavItem, external?: boolean) =>
    items.push(external ? { ...item, placement, external } : { ...item, placement });

  // Always at the top.
  add("pinned", { href: base, label: t("overview"), icon: "overview", exact: true });
  // Today: one property's day on one screen, for people who run a shift.
  if (!input.frontline) add("pinned", { href: `${base}/today`, label: t("today"), icon: "today" });
  if (input.approver)
    add("pinned", {
      href: `${base}/approvals`,
      label: t("approvals"),
      icon: "approvals",
      badge: input.approvalsBadge || undefined,
    });

  // Shift
  add("shift", {
    href: m.has("tasks")
      ? `${base}/tasks`
      : m.has("daily_operations")
        ? `${base}/checklists`
        : `${base}/actions`,
    label: t("workflows"),
    short: t("short.workflows"),
    icon: "tasks",
    match: [`${base}/tasks`, `${base}/checklists`, `${base}/actions`],
  });
  if (m.has("briefings"))
    add("shift", { href: `${base}/briefings`, label: t("briefings"), icon: "briefings" });
  if (m.has("incidents") || m.has("handovers"))
    add("shift", {
      href: m.has("incidents") ? `${base}/issues` : `${base}/handovers`,
      label: t("incidents"),
      short: m.has("incidents") ? t("short.issues") : t("short.incidents"),
      icon: m.has("incidents") ? "issues" : "handovers",
      match: [`${base}/issues`, `${base}/handovers`],
    });

  // Safety
  if (m.has("food_safety"))
    add("safety", {
      href: `${base}/food-safety`,
      label: t("foodSafety"),
      short: t("short.foodSafety"),
      icon: "foodSafety",
    });
  if (m.has("allergens"))
    add("safety", {
      href: `${base}/allergens`,
      label: t("allergens"),
      short: t("short.allergens"),
      icon: "allergens",
    });
  if (m.has("audits") && (can("audits.conduct") || can("audits.manage")))
    add("safety", {
      href: `${base}/audits`,
      label: t("audits"),
      short: t("short.audits"),
      icon: "audits",
    });

  // People
  if (m.has("rota"))
    add("people", {
      href: `${base}/rota`,
      label: t("rota"),
      short: t("short.rota"),
      icon: "rota",
      exclude: [`${base}/rota/timesheets`, `${base}/rota/clocking`],
    });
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
      label: t("workforce"),
      short: t("short.workforce"),
      icon: "staff",
    });

  // Property
  if (m.has("maintenance"))
    add("property", {
      href: `${base}/maintenance`,
      label: t("maintenance"),
      short: t("short.maintenance"),
      icon: "maintenance",
    });
  if (m.has("stock") && (can("stock.count") || can("stock.manage")))
    add("property", {
      href: `${base}/stock`,
      label: t("stock"),
      short: t("short.stock"),
      icon: "stock",
    });
  // Every member of a business with Events on: people with no events permission only see the
  // function sheets shared with them (the list is filtered by the database).
  if (m.has("events"))
    add("property", {
      href: `${base}/events`,
      label: t("events"),
      short: t("short.events"),
      icon: "events",
    });

  // Know-how
  if (m.has("sop_library"))
    add("knowHow", {
      href: `${base}/sops`,
      label: t("knowledge"),
      short: t("short.knowledge"),
      icon: "sops",
    });
  if (
    m.has("assistant") &&
    (can("assistant.ask") || can("assistant.copilot") || can("assistant.manage"))
  )
    add("knowHow", {
      href: `${base}/assistant`,
      label: t("assistant"),
      short: t("short.assistant"),
      icon: "assistant",
    });

  // Reports
  if (m.has("reporting") && can("reports.view"))
    add("reports", {
      href: `${base}/reports`,
      label: t("reports"),
      short: t("short.reports"),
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

/** Pinned pages, then the groups in a fixed order (one-page groups become plain links), then the foot. */
export function shapeNav(items: PlacedItem[], groupLabels: Record<NavGroupKey, string>): NavModel {
  const entries: NavEntry[] = [];
  for (const key of NAV_GROUPS) {
    const inGroup = items.filter((i) => i.placement === key).map(strip);
    if (inGroup.length === 1) entries.push({ kind: "link", item: inGroup[0] });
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
    ...model.footer,
  ];
  return opts?.includeExternal ? all : all.filter((i) => !i.external);
}
