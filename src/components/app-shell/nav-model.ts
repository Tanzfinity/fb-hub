import type { PermissionKey } from "@/core/permissions";
import type { NavItem } from "./nav-link";

/**
 * The main navigation as plain data: which pages a person sees (from enabled
 * modules and permissions) and how they are grouped in the menu (spec §4 of the
 * navy redesign). Pure, so the sidebar, the jump box, the More page and tests share it.
 * Hiding links is a convenience; server code and RLS enforce access.
 */

export type NavGroupKey =
  | "briefing"
  | "operations"
  | "guests"
  | "fnb"
  | "events"
  | "rooms"
  | "spa"
  | "people"
  | "finance"
  | "safety"
  | "maintenance"
  | "marketing"
  | "intelligence";
/** "single": a page of its own after the groups (Tasks, Approvals, Reports). */
export type NavPlacement = "pinned" | NavGroupKey | "single" | "footer";
export type PlacedItem = NavItem & { placement: NavPlacement; external?: boolean };
/**
 * `home` is where the area's sidebar link goes (owner, 11/12/2026): its own dashboard
 * (`/areas/<slug>`) when it has several sections or is Intelligence (Daily Briefing too since
 * 12/12/2026), otherwise its one page.
 */
export type NavEntry =
  | {
      kind: "link";
      key: NavGroupKey;
      item: NavItem;
      home: NavItem;
      /** The page under its own name, where `item` carries the domain's name (Rooms, Finance, …). */
      page?: NavItem;
    }
  | {
      kind: "group";
      key: NavGroupKey;
      label: string;
      icon: string;
      items: NavItem[];
      home: NavItem;
    }
  /** A domain with no module yet, shown to managers as "Soon" (not a link). */
  | { kind: "soon"; key: NavGroupKey; label: string; icon: string };
export type NavModel = {
  pinned: NavItem[];
  entries: NavEntry[];
  singles: NavItem[];
  footer: NavItem[];
};

/** The hospitality domains in menu order (owner, 11/12/2026, from the Amethyst reference). */
export const NAV_GROUPS: readonly NavGroupKey[] = [
  "briefing",
  "operations",
  "guests",
  "fnb",
  "events",
  "rooms",
  "spa",
  "people",
  "finance",
  "safety",
  "maintenance",
  "marketing",
  "intelligence",
];

/** Domains whose one page is shown under the domain's own name (Rooms & Housekeeping, …). */
const NAMED_LINKS: ReadonlySet<NavGroupKey> = new Set([
  "rooms",
  "finance",
  "maintenance",
  "intelligence",
]);

/** Addresses of the area dashboards (`/areas/<slug>`). */
export const AREA_SLUGS: Partial<Record<NavGroupKey, string>> = {
  briefing: "briefing",
  operations: "operations",
  fnb: "food-beverage",
  rooms: "rooms",
  people: "people",
  finance: "finance",
  safety: "safety",
  maintenance: "maintenance",
  intelligence: "intelligence",
};

/** Areas with a dashboard even with one section (more is coming there; owner, 11/12/2026). */
const ALWAYS_DASHBOARD: ReadonlySet<NavGroupKey> = new Set(["intelligence"]);

/** Domains with no module yet: listed as "Soon" for people who manage the business (Spa only
 * while its module is off: a domain with pages is never "Soon"). */
export const SOON_GROUPS: ReadonlySet<NavGroupKey> = new Set(["guests", "spa", "marketing"]);

const GROUP_ICONS: Record<NavGroupKey, string> = {
  briefing: "briefing",
  operations: "operations",
  guests: "guests",
  fnb: "fnb",
  events: "events",
  rooms: "rooms",
  spa: "spa",
  people: "people",
  finance: "finance",
  safety: "safety",
  maintenance: "maintenance",
  marketing: "marketing",
  intelligence: "intelligence",
};

const under = (pathname: string, prefix: string) =>
  pathname === prefix || pathname.startsWith(`${prefix}/`);

export function isNavItemActive(item: NavItem, pathname: string) {
  if (item.exclude?.some((p) => under(pathname, p))) return false;
  // Exact items may still name other pages of theirs (`match`): a department manager's Home also
  // owns their own department's page.
  if (item.exact) return pathname === item.href || !!item.match?.some((p) => under(pathname, p));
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
  /** The person sees Regulatory Intelligence (showsRegulatory). */
  regulatory?: boolean;
  t: (key: string) => string;
}): PlacedItem[] {
  const { base, modules: m, can, t } = input;
  const items: PlacedItem[] = [];
  const add = (placement: NavPlacement, item: NavItem, external?: boolean) =>
    items.push(external ? { ...item, placement, external } : { ...item, placement });

  // Always at the top.
  add("pinned", { href: base, label: t("overview"), icon: "overview", exact: true });
  // Today: one property's day on one screen, for people who run a shift. A home tab beside
  // Overview since 17/12/2026 (Phase A1), so it is in no menu area.
  if (!input.frontline) add("pinned", { href: `${base}/today`, label: t("today"), icon: "today" });
  // My work (Phase A4): everyone's one inbox, with the one count (approvals and unread
  // notifications), so Approvals no longer carries a count of its own.
  add("pinned", {
    href: `${base}/inbox`,
    label: t("myWork"),
    icon: "inbox",
    liveBadge: "work",
  });

  // Briefing
  // Briefings first: it is the page the phone bar's Briefing tab opens, so the group's first
  // page and that tab always agree.
  if (m.has("briefings"))
    add("briefing", { href: `${base}/briefings`, label: t("briefings"), icon: "briefings" });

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
  if (m.has("tasks"))
    add("operations", { href: `${base}/tasks`, label: t("tasks"), icon: "tasks" });
  if (m.has("incidents"))
    add("operations", {
      href: `${base}/issues`,
      label: t("issues"),
      icon: "issues",
    });
  // The Action Centre is core: always there.
  add("operations", { href: `${base}/actions`, label: t("actions"), icon: "actions" });
  if (input.approver)
    add("operations", {
      href: `${base}/approvals`,
      label: t("approvals"),
      icon: "approvals",
      badge: input.approvalsBadge || undefined,
    });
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

  // Food & Beverage: the Restaurant, Kitchen and Bar pages gather what the modules already record.
  const foodSafety =
    m.has("food_safety") && (can("food_safety.record") || can("food_safety.manage"));
  const stock = m.has("stock") && (can("stock.count") || can("stock.manage"));
  if (m.has("daily_operations") || m.has("allergens") || m.has("events") || m.has("rota"))
    add("fnb", { href: `${base}/restaurant`, label: t("restaurant"), icon: "restaurant" });
  if (foodSafety || m.has("allergens") || stock)
    add("fnb", { href: `${base}/kitchen`, label: t("kitchen"), icon: "kitchen" });
  // Events is a department of its own (owner, 17/12/2026). Every member of a business with Events
  // on: people with no events permission only see the function sheets shared with them (the list
  // is filtered by the database).
  if (m.has("events"))
    add("events", {
      href: `${base}/events`,
      label: t("events"),
      icon: "events",
    });
  if (stock || m.has("daily_operations"))
    add("fnb", { href: `${base}/bar`, label: t("bar"), icon: "bar" });
  if (m.has("allergens"))
    add("fnb", {
      href: `${base}/allergens`,
      label: t("allergens"),
      icon: "allergens",
    });
  // The stock suppliers are here; the approved ones are with the HACCP records, under Safety.
  const suppliers = m.has("stock") && can("stock.manage") ? `${base}/stock/suppliers` : null;
  if (stock)
    add("fnb", {
      href: `${base}/stock`,
      label: t("stock"),
      icon: "stock",
      ...(suppliers ? { exclude: [suppliers] } : {}),
    });
  if (suppliers) add("fnb", { href: suppliers, label: t("suppliers"), icon: "suppliers" });

  // Rooms & Housekeeping
  if (
    m.has("housekeeping") &&
    (can("housekeeping.view") ||
      can("housekeeping.clean") ||
      can("housekeeping.inspect") ||
      can("housekeeping.manage"))
  ) {
    add("rooms", {
      href: `${base}/housekeeping`,
      label: t("housekeeping"),
      icon: "housekeeping",
      exclude: [`${base}/housekeeping/lost`],
    });
    add("rooms", {
      href: `${base}/housekeeping/lost`,
      label: t("lostProperty"),
      icon: "lostProperty",
    });
  }

  // Spa & Wellness: its own dashboard at /spa (the area has no /areas page)
  if (
    m.has("spa") &&
    (can("spa.view") || can("spa.book") || can("spa.manage") || can("spa.consult"))
  ) {
    add("spa", { href: `${base}/spa`, label: t("spaDashboard"), icon: "spa", exact: true });
    add("spa", {
      href: `${base}/spa/diary`,
      label: t("spaDiary"),
      icon: "rota",
      match: [`${base}/spa/appointments`],
    });
    add("spa", { href: `${base}/spa/my-day`, label: t("spaMyDay"), icon: "profile" });
    if (can("spa.manage")) {
      add("spa", { href: `${base}/spa/treatments`, label: t("spaTreatments"), icon: "treatments" });
      add("spa", { href: `${base}/spa/setup`, label: t("spaSetup"), icon: "settings" });
    }
  }

  // People & Workforce
  const planning = m.has("rota") && can("rota.manage");
  const pay = m.has("staff") && m.has("hr_pay") && can("pay.manage");
  if (m.has("rota"))
    add("people", {
      href: `${base}/rota`,
      label: t("rota"),
      icon: "rota",
      exclude: [
        `${base}/rota/timesheets`,
        `${base}/rota/clocking`,
        ...(planning ? [`${base}/rota/planning`] : []),
      ],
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
      ...(pay ? { exclude: [`${base}/staff/pay`] } : {}),
    });

  // Finance & Commercial: the Finance module, labour budgets and pay rates.
  if (m.has("finance") && can("finance.view"))
    add("finance", { href: `${base}/finance`, label: t("finance"), icon: "finance" });
  if (planning)
    add("finance", { href: `${base}/rota/planning`, label: t("labour"), icon: "labour" });
  if (pay) add("finance", { href: `${base}/staff/pay`, label: t("pay"), icon: "pay" });

  // Safety & Compliance
  if (m.has("food_safety"))
    add("safety", {
      href: `${base}/food-safety`,
      label: t("foodSafety"),
      icon: "foodSafety",
      exclude: foodSafety
        ? [`${base}/food-safety/haccp`, `${base}/food-safety/suppliers`]
        : undefined,
    });
  if (foodSafety)
    add("safety", { href: `${base}/food-safety/haccp`, label: t("haccp"), icon: "haccp" });
  if (foodSafety)
    add("safety", {
      href: `${base}/food-safety/suppliers`,
      label: t("approvedSuppliers"),
      icon: "suppliers",
    });
  if (m.has("audits") && (can("audits.conduct") || can("audits.manage")))
    add("safety", {
      href: `${base}/audits`,
      label: t("audits"),
      icon: "audits",
    });
  // Regulatory Intelligence sits with Safety & Compliance (owner, 17/12/2026), with its count.
  if (input.regulatory)
    add("safety", {
      href: `${base}/regulatory`,
      label: t("regulatory"),
      icon: "regulatory",
      liveBadge: "regulatory",
    });

  // Maintenance & Facilities
  if (m.has("maintenance"))
    add("maintenance", {
      href: `${base}/maintenance`,
      label: t("maintenance"),
      icon: "maintenance",
    });

  // Reports & Insights (the Intelligence domain)
  if (input.reports ?? (m.has("reporting") && can("reports.view")))
    add("intelligence", {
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

/** One department's page (`/app/<org>/departments/<id>`), whatever the person's level. */
export function isDepartmentPage(pathname: string): boolean {
  return /^\/app\/[^/]+\/departments\/[^/]+\/?$/.test(pathname);
}

/**
 * The menu of someone limited to their departments: only the pages in `pages` (addresses under the
 * workspace, "" for the home; core/department-menu.ts), with the foot (Settings, Help) as it
 * was. The home carries `homeLabel` and is also lit on their own departments' pages. Everything
 * built from the menu (header, More, jump box, pins, phone tabs, area pages) follows.
 */
export function narrowNav(
  items: PlacedItem[],
  scope: {
    base: string;
    pages: ReadonlySet<string>;
    homeLabel: string;
    departmentIds: readonly string[];
  },
): PlacedItem[] {
  const own = scope.departmentIds.map((id) => `${scope.base}/departments/${id}`);
  return items
    .filter((i) => i.placement === "footer" || scope.pages.has(i.href.slice(scope.base.length)))
    .map((i) => {
      if (i.href === scope.base) return { ...i, label: scope.homeLabel, icon: "home", match: own };
      if (i.href === `${scope.base}/departments`) return { ...i, exclude: own };
      return i;
    });
}

function strip(item: PlacedItem): NavItem {
  const copy: Partial<PlacedItem> = { ...item };
  delete copy.placement;
  return copy as NavItem;
}

/**
 * Overview, then the domains in a fixed order: empty domains are left out (or listed as "Soon"
 * when `soon` is set and the domain has no module yet), a domain with one page becomes a plain
 * link (under the domain's name for Rooms, Finance, Maintenance and Reports), then the foot.
 */
export function shapeNav(
  items: PlacedItem[],
  groupLabels: Record<NavGroupKey, string>,
  opts?: { soon?: boolean },
): NavModel {
  const entries: NavEntry[] = [];
  const base = items.find((i) => i.placement === "pinned")?.href ?? "";
  const dashboard = (key: NavGroupKey): NavItem => ({
    href: `${base}/areas/${AREA_SLUGS[key]}`,
    label: groupLabels[key],
    icon: GROUP_ICONS[key],
    exact: true,
  });
  for (const key of NAV_GROUPS) {
    const inGroup = items.filter((i) => i.placement === key).map(strip);
    if (inGroup.length === 1) {
      // An area that always has its dashboard (Intelligence) keeps its one page's own name: the
      // dashboard carries the area's name in the menu, the page is a tab beside it.
      const always = ALWAYS_DASHBOARD.has(key) && !!AREA_SLUGS[key];
      const item =
        NAMED_LINKS.has(key) && !always
          ? { ...inGroup[0], label: groupLabels[key], icon: GROUP_ICONS[key] }
          : inGroup[0];
      entries.push({
        kind: "link",
        key,
        item,
        home: always ? dashboard(key) : item,
        ...(item === inGroup[0] ? {} : { page: inGroup[0] }),
      });
    } else if (inGroup.length > 1) {
      entries.push({
        kind: "group",
        key,
        label: groupLabels[key],
        icon: GROUP_ICONS[key],
        items: inGroup,
        // An area without an /areas page (Spa) opens its first page, its own dashboard.
        home: AREA_SLUGS[key] ? dashboard(key) : inGroup[0],
      });
    } else if (opts?.soon && SOON_GROUPS.has(key))
      entries.push({ kind: "soon", key, label: groupLabels[key], icon: GROUP_ICONS[key] });
  }
  return {
    pinned: items.filter((i) => i.placement === "pinned").map(strip),
    entries,
    singles: items.filter((i) => i.placement === "single").map(strip),
    footer: items.filter((i) => i.placement === "footer").map(strip),
  };
}

/** The area's sections in menu order: its dashboard first when it has one. */
export function sectionsOf(entry: Exclude<NavEntry, { kind: "soon" }>): NavItem[] {
  const pages = entry.kind === "group" ? entry.items : [entry.item];
  return pages.some((p) => p.href === entry.home.href) ? pages : [entry.home, ...pages];
}

/** Areas with tabs: several sections, or a dashboard of their own. */
function tabbed(entry: NavEntry): entry is Exclude<NavEntry, { kind: "soon" }> {
  return entry.kind !== "soon" && sectionsOf(entry).length > 1;
}

/** The area holding the current page (only areas with tabs: several sections or a dashboard). */
export function activeGroup(model: NavModel, pathname: string): NavGroupKey | null {
  for (const entry of model.entries)
    if (tabbed(entry) && sectionsOf(entry).some((i) => isNavItemActive(i, pathname)))
      return entry.key;
  return null;
}

/** The tab row for the area holding the current page, or null outside an area with tabs. */
export function areaTabs(
  model: NavModel,
  pathname: string,
): { key: NavGroupKey; label: string; tabs: NavItem[] } | null {
  // A department's page loads "Needs attention" itself; tabs would read the Action Centre again.
  if (isDepartmentPage(pathname)) return null;
  const key = activeGroup(model, pathname);
  const entry = model.entries.find((e) => e.key === key);
  if (!entry || !tabbed(entry)) return null;
  return {
    key: entry.key,
    label: entry.kind === "group" ? entry.label : entry.home.label,
    tabs: sectionsOf(entry),
  };
}

/**
 * The model with the menu's service pages (Prep list, 86 board, Refusals log) added to Food &
 * Beverage: staff phones show one row of links above a page, so it must hold every page the row
 * inside Restaurant, Kitchen and Bar has. A page under another one's address (/kitchen/prep) lights
 * only itself.
 */
export function withServicePages(model: NavModel, service: readonly NavItem[]): NavModel {
  return {
    ...model,
    entries: model.entries.map((entry): NavEntry => {
      if (entry.key !== "fnb" || entry.kind === "soon") return entry;
      const own = entry.kind === "group" ? entry.items : [entry.item];
      const added = service.filter((p) => !own.some((i) => i.href === p.href));
      if (!added.length) return entry;
      const holds = own.map((item) => {
        const inside = added.filter((p) => p.href.startsWith(`${item.href}/`)).map((p) => p.href);
        return inside.length ? { ...item, exclude: [...(item.exclude ?? []), ...inside] } : item;
      });
      // Beside the service pages the row already has; with none, at the end.
      const last = own.findLastIndex((i) => service.some((p) => p.href === i.href));
      const after = last < 0 ? own.length : last + 1;
      return {
        kind: "group",
        key: entry.key,
        label: entry.kind === "group" ? entry.label : entry.home.label,
        icon: GROUP_ICONS[entry.key],
        items: [...holds.slice(0, after), ...added, ...holds.slice(after)],
        home: entry.home,
      };
    }),
  };
}

/** A section with pages of its own: `href` is its first page. */
export type SectionPages = { href: string; pages: readonly { href: string; label: string }[] };

/**
 * The model with the section that holds the current page opened: on a staff phone the one row above
 * a Stock page is Stock's own pages and then the rest of Food & Beverage, its dashboard first, so the
 * page needs no second row and the pages used together are on screen together. A page the area
 * already lists stays one tab, under the area's name for it.
 */
export function withOpenSection(
  model: NavModel,
  sections: readonly SectionPages[],
  pathname: string,
): NavModel {
  const section = sections.find((s) => under(pathname, s.href));
  if (!section) return model;
  return {
    ...model,
    entries: model.entries.map((entry): NavEntry => {
      if (entry.kind === "soon") return entry;
      const own = entry.kind === "group" ? entry.items : [entry.item];
      const first = own.find((i) => i.href === section.href);
      if (!first) return entry;
      const inside = section.pages.map((p): NavItem => {
        const listed = p === section.pages[0] ? undefined : own.find((i) => i.href === p.href);
        if (listed) return listed;
        // Each page lights only its own tab, so the first one leaves the others out.
        const others = section.pages
          .map((q) => q.href)
          .filter((h) => h !== p.href && under(h, p.href));
        return { icon: first.icon, ...p, ...(others.length ? { exclude: others } : {}) };
      });
      const rest = [...(own.some((i) => i.href === entry.home.href) ? [] : [entry.home]), ...own];
      return {
        kind: "group",
        key: entry.key,
        label: entry.kind === "group" ? entry.label : entry.home.label,
        icon: GROUP_ICONS[entry.key],
        items: [...inside, ...rest.filter((i) => !section.pages.some((p) => p.href === i.href))],
        home: entry.home,
      };
    }),
  };
}

/** The area whose dashboard is at `/areas/<slug>`, if the person has that dashboard. */
export function areaBySlug(model: NavModel, slug: string) {
  return model.entries.find(
    (e): e is Exclude<NavEntry, { kind: "soon" }> =>
      e.kind !== "soon" && AREA_SLUGS[e.key] === slug && e.home.href.endsWith(`/areas/${slug}`),
  );
}

/** One flat list in sidebar order; external pages (Help) only when asked for. */
export function flattenNav(model: NavModel, opts?: { includeExternal?: boolean }): NavItem[] {
  const all = [
    ...model.pinned,
    ...model.entries.flatMap((e) =>
      e.kind === "link" ? [e.item] : e.kind === "group" ? e.items : [],
    ),
    ...model.singles,
    ...model.footer,
  ];
  return opts?.includeExternal ? all : all.filter((i) => !i.external);
}

/** An area in the sidebar or rail: a group of sections, or a single page. */
export type NavArea = Exclude<NavEntry, { kind: "soon" }>;

/** The one link an area shows in the sidebar and rail: its home, named and drawn as the area. */
export function areaLink(e: NavArea): NavItem {
  // A single-page area's home is its page (named as the area where the menu names it so) or,
  // for Intelligence, its dashboard, which carries the area's name.
  return e.kind === "group" ? { ...e.home, label: e.label, icon: e.icon } : e.home;
}

/** The section whose count the area shows (Approvals in Operations, for example). */
export function countedPage(e: NavArea): NavItem {
  const pages = e.kind === "group" ? e.items : [e.item];
  return pages.find((i) => i.badge !== undefined || i.liveBadge !== undefined) ?? pages[0];
}
