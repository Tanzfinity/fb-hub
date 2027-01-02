import type { PermissionKey } from "@/core/permissions";
import type { JumpItem } from "./jump-filter";
import type { NavItem } from "./nav-link";
import { AREA_SLUGS, flattenNav, isNavItemActive, type NavModel } from "./nav-model";

/**
 * The word menus of the header, All pages and the phone's Menu (design 2026-12-23, section
 * 4). A page `NavModel` already has is shown when the model has it, so its rule is written once;
 * the pages added here carry the rule their own page checks. Hiding a link is a convenience: every
 * page and the database check again. Pure.
 */
export type MenuKey =
  "operations" | "fnb" | "events" | "rooms" | "spa" | "people" | "finance" | "safety" | "reports";
export type MenuColumn = { key: string; label: string | null; pages: NavItem[] };
export type Menu = { key: MenuKey; label: string; columns: MenuColumn[] };
export type MenuGate = {
  modules: ReadonlySet<string>;
  can: (p: PermissionKey) => boolean;
  /** The person can open at least one workforce report (core/workforce-reports.ts). */
  workforceReports: boolean;
};

/** Any of these opens the events calendar (people with shared sheets only have the Events page). */
export const EVENTS_CALENDAR: PermissionKey[] = [
  "events.view",
  "events.manage",
  "events.sheets",
  "events.menu",
  "events.invoices",
];

type Page = {
  /** Its words are `app.menus.pages.<key>`. */
  key: string;
  /** Address under the workspace. */
  path: string;
  /** Pages that are not in `NavModel`: the same check the page makes. */
  show?: (g: MenuGate) => boolean;
  /** Pages reached from this one and not in the menu: the search box finds them, and they belong to it. */
  inside?: { key: string; path: string }[];
};
type Column = { key: string; heading?: false; pages: Page[] };

const any = (g: MenuGate, ...keys: PermissionKey[]) => keys.some((k) => g.can(k));
const stock = (g: MenuGate) => g.modules.has("stock") && any(g, "stock.count", "stock.manage");
const spa = (g: MenuGate) =>
  g.modules.has("spa") && any(g, "spa.view", "spa.book", "spa.manage", "spa.consult");
const finance = (g: MenuGate) => g.modules.has("finance") && g.can("finance.view");
const budgets = (g: MenuGate) =>
  g.modules.has("finance") && any(g, "finance.view", "finance.budget", "finance.approve_budget");
const capex = (g: MenuGate) =>
  g.modules.has("finance") && any(g, "finance.view", "finance.capex", "finance.approve_capex");
/** Finance settings holds them (owner, 27/12/2026). */
const FINANCE_SETUP = [
  { key: "financeSales", path: "/finance/sales" },
  { key: "financeImport", path: "/finance/import" },
];
const hr = (g: MenuGate) => g.modules.has("staff") && g.modules.has("hr_pay") && g.can("hr.view");
/** Bonuses and pay changes: whoever may ask for one or decide. */
const payAsked = (g: MenuGate) =>
  g.modules.has("staff") &&
  g.modules.has("hr_pay") &&
  (g.can("pay.manage") || g.can("hr.approve") || g.can("staff.reviews"));
/** Changes is a tab for every holder of hr.cases, whether or not there is a change: the menu gives nothing away. */
const cases = (g: MenuGate) =>
  g.modules.has("staff") && g.modules.has("hr_pay") && g.can("hr.cases");
const HEADCOUNT = { key: "headcount", path: "/staff/hr-plan/headcount" };
const HR_CHANGES = { key: "hrChanges", path: "/staff/hr-plan/changes" };
/** Tabs of HR documents. */
const HR_DOCUMENTS = [
  { key: "hrLetters", path: "/staff/documents/letters" },
  { key: "unionStatement", path: "/staff/documents/union" },
];
const planner = (g: MenuGate) => g.modules.has("rota") && g.can("rota.manage");

const MAP: readonly { key: MenuKey; columns: readonly Column[] }[] = [
  {
    key: "operations",
    columns: [
      {
        key: "day",
        pages: [
          { key: "checklists", path: "/checklists" },
          { key: "tasks", path: "/tasks" },
          { key: "handovers", path: "/handovers" },
          { key: "briefings", path: "/briefings" },
          { key: "departments", path: "/departments" },
        ],
      },
      {
        key: "problems",
        pages: [
          { key: "issues", path: "/issues" },
          { key: "maintenance", path: "/maintenance" },
          {
            key: "equipment",
            path: "/maintenance/equipment",
            show: (g) => g.modules.has("maintenance"),
          },
        ],
      },
      {
        key: "guides",
        pages: [{ key: "sops", path: "/sops" }],
      },
    ],
  },
  {
    key: "fnb",
    columns: [
      {
        key: "service",
        pages: [
          { key: "restaurant", path: "/restaurant" },
          { key: "kitchen", path: "/kitchen" },
          { key: "bar", path: "/bar" },
          {
            key: "prep",
            path: "/kitchen/prep",
            show: (g) => g.modules.has("daily_operations") && any(g, "fnb.prep", "fnb.prep_manage"),
          },
          {
            key: "eightySix",
            path: "/eighty-six",
            show: (g) => g.modules.has("daily_operations"),
          },
          {
            key: "refusals",
            path: "/bar/refusals",
            show: (g) =>
              g.modules.has("daily_operations") &&
              any(g, "fnb.refusals_record", "fnb.refusals_view"),
          },
        ],
      },
      {
        key: "allergens",
        pages: [
          { key: "allergens", path: "/allergens" },
          {
            key: "allergyCheck",
            path: "/allergens/check",
            show: (g) => g.modules.has("allergens"),
          },
          {
            key: "staffMenus",
            path: "/allergens/menus",
            show: (g) =>
              g.modules.has("allergens") && any(g, "allergens.manage", "allergens.approve"),
          },
          {
            key: "costing",
            path: "/stock/costing",
            show: (g) =>
              g.modules.has("stock") && g.modules.has("allergens") && g.can("stock.manage"),
          },
        ],
      },
      {
        key: "stock",
        pages: [
          { key: "stock", path: "/stock" },
          { key: "waste", path: "/stock/waste", show: stock },
          {
            key: "stockOrder",
            path: "/stock/order",
            show: (g) => g.modules.has("stock") && g.can("stock.manage"),
          },
          { key: "deliveries", path: "/stock/deliveries", show: stock },
          { key: "stocktakes", path: "/stock/stocktakes", show: stock },
          { key: "suppliers", path: "/stock/suppliers" },
        ],
      },
    ],
  },
  {
    key: "events",
    columns: [
      {
        key: "events",
        heading: false,
        pages: [
          { key: "events", path: "/events" },
          {
            key: "eventCalendar",
            path: "/events/calendar",
            show: (g) => g.modules.has("events") && EVENTS_CALENDAR.some((p) => g.can(p)),
          },
          {
            key: "eventEnquiries",
            path: "/events/enquiries",
            show: (g) => g.modules.has("events") && any(g, "events.manage", "events.invoices"),
          },
          {
            key: "eventInvoices",
            path: "/events/invoices",
            show: (g) => g.modules.has("events") && g.can("events.invoices"),
          },
          { key: "eventTasks", path: "/events/tasks", show: (g) => g.modules.has("events") },
          {
            key: "eventRooms",
            path: "/events/rooms",
            show: (g) => g.modules.has("events") && g.can("events.manage"),
          },
          {
            key: "eventSettings",
            path: "/events/settings",
            show: (g) => g.modules.has("events") && g.can("events.manage"),
          },
        ],
      },
    ],
  },
  {
    key: "rooms",
    columns: [
      {
        key: "rooms",
        heading: false,
        pages: [
          { key: "housekeeping", path: "/housekeeping" },
          {
            key: "assignRooms",
            path: "/housekeeping/assign",
            show: (g) => g.modules.has("housekeeping") && g.can("housekeeping.inspect"),
          },
          { key: "lostProperty", path: "/housekeeping/lost" },
          {
            key: "roomsSetup",
            path: "/housekeeping/setup",
            show: (g) => g.modules.has("housekeeping") && g.can("housekeeping.manage"),
          },
        ],
      },
    ],
  },
  {
    key: "spa",
    columns: [
      {
        key: "spaDay",
        pages: [
          { key: "spa", path: "/spa" },
          { key: "spaDiary", path: "/spa/diary" },
          { key: "spaMyDay", path: "/spa/my-day" },
          { key: "spaBookings", path: "/spa/bookings", show: spa },
          { key: "spaWaitlist", path: "/spa/waitlist", show: spa },
          {
            key: "spaVouchers",
            path: "/spa/vouchers",
            show: (g) => g.modules.has("spa") && any(g, "spa.manage", "spa.book"),
          },
        ],
      },
      {
        key: "spaSetup",
        pages: [
          { key: "spaTreatments", path: "/spa/treatments" },
          {
            key: "spaPackages",
            path: "/spa/packages",
            show: (g) => g.modules.has("spa") && g.can("spa.manage"),
          },
          { key: "spaSettings", path: "/spa/setup" },
        ],
      },
    ],
  },
  {
    key: "people",
    // The approved HR plan (29/12/2026): four columns, one click to each page. Tabs inside a page (letters, the union
    // statement) are not entries here.
    columns: [
      {
        key: "rota",
        pages: [
          { key: "rota", path: "/rota" },
          { key: "weekPlan", path: "/rota/week-plan", show: planner },
          { key: "labour", path: "/rota/planning" },
          { key: "shiftNotice", path: "/rota/notice", show: planner },
          { key: "clock", path: "/clock" },
          { key: "requests", path: "/requests" },
          { key: "timesheets", path: "/rota/timesheets" },
          // Where a manager decides what the team asked for; also reached from Approvals.
          { key: "teamRequests", path: "/approvals/requests", show: planner },
          { key: "leave", path: "/rota/leave", show: planner },
          { key: "absence", path: "/rota/absence", show: planner },
        ],
      },
      {
        key: "team",
        pages: [
          { key: "staff", path: "/staff" },
          {
            key: "newStarters",
            path: "/staff/new-starters",
            show: (g) => g.modules.has("staff") && g.can("staff.new_starters"),
          },
          {
            key: "onboardingSteps",
            path: "/staff/onboarding",
            show: (g) => g.modules.has("staff") && g.can("staff.manage"),
          },
          { key: "contracts", path: "/rota/people", show: planner },
          { key: "hrDocuments", path: "/staff/documents", show: hr, inside: HR_DOCUMENTS },
          {
            key: "joinersLeavers",
            path: "/staff/joiners-leavers",
            show: (g) => g.modules.has("staff") && g.can("people.manage"),
          },
        ],
      },
      {
        key: "growing",
        pages: [
          {
            key: "goals",
            path: "/staff/goals",
            show: (g) =>
              g.modules.has("staff") &&
              g.modules.has("hr_pay") &&
              (g.can("staff.reviews") || g.can("hr.view")),
            inside: [
              { key: "careerPaths", path: "/staff/goals/paths" },
              { key: "successors", path: "/staff/goals/successors" },
            ],
          },
          {
            key: "surveys",
            path: "/staff/surveys",
            show: hr,
            inside: [
              { key: "activities", path: "/staff/surveys/activities" },
              { key: "hrQuestions", path: "/staff/surveys/questions" },
            ],
          },
          { key: "skills", path: "/staff/skills", show: (g) => g.modules.has("staff") },
          {
            key: "qualifications",
            path: "/staff/competency",
            show: (g) => g.modules.has("staff") && g.can("staff.view"),
          },
          {
            key: "hiring",
            path: "/staff/hiring",
            show: (g) =>
              g.modules.has("staff") &&
              g.modules.has("hr_pay") &&
              (g.can("hr.hire") || g.can("hr.approve")),
          },
          {
            // Every holder of hr.cases, whether or not there is a case: the menu gives nothing away.
            key: "cases",
            path: "/staff/cases",
            show: cases,
          },
        ],
      },
      {
        key: "payroll",
        pages: [
          { key: "pay", path: "/staff/pay" },
          {
            key: "sicknessCost",
            path: "/staff/pay/sickness",
            show: (g) =>
              g.modules.has("staff") &&
              g.modules.has("hr_pay") &&
              g.modules.has("rota") &&
              g.can("pay.manage"),
          },
          {
            key: "hrLog",
            path: "/staff/hr-log",
            show: (g) => g.modules.has("staff") && g.modules.has("hr_pay") && g.can("audit.view"),
          },
          { key: "payBands", path: "/staff/pay/bands", show: payAsked },
          {
            key: "tips",
            path: "/staff/tips",
            show: (g) => g.modules.has("staff") && g.modules.has("hr_pay") && g.can("pay.manage"),
          },
          { key: "benefits", path: "/staff/benefits", show: hr },
          {
            key: "hrPlan",
            path: "/staff/hr-plan",
            show: (g) => hr(g) && cases(g),
            inside: [HEADCOUNT, HR_CHANGES],
          },
          {
            key: "hrPlan",
            path: "/staff/hr-plan",
            show: (g) => hr(g) && !cases(g),
            inside: [HEADCOUNT],
          },
          { ...HR_CHANGES, show: (g) => cases(g) && !hr(g) },
          { key: "hrSetup", path: "/staff/hr-setup", show: hr },
        ],
      },
    ],
  },
  {
    key: "finance",
    columns: [
      {
        key: "finance",
        heading: false,
        pages: [
          { key: "finance", path: "/finance" },
          {
            key: "financeProfit",
            path: "/finance/profit-and-loss",
            show: finance,
            inside: [{ key: "financeGross", path: "/finance/gross-profit" }],
          },
          { key: "financeBudgets", path: "/finance/budgets", show: budgets },
          // One entry, two halves: the cash flow for those who may open it, the bills for everybody else.
          {
            key: "financeCosts",
            path: "/finance/cash-flow",
            show: (g) => finance(g) && g.can("finance.cash"),
            inside: [
              { key: "financeDays", path: "/finance/daily-close" },
              { key: "financeBills", path: "/finance/costs" },
              { key: "financeHeld", path: "/finance/money-held" },
            ],
          },
          {
            key: "financeCosts",
            path: "/finance/costs",
            show: (g) => finance(g) && !g.can("finance.cash"),
            inside: [
              { key: "financeDays", path: "/finance/daily-close" },
              { key: "financeHeld", path: "/finance/money-held" },
            ],
          },
          // Somebody who only approves bills sees those that wait for approval.
          {
            key: "financeBills",
            path: "/finance/costs",
            show: (g) =>
              g.modules.has("finance") && !g.can("finance.view") && g.can("finance.approve_bills"),
          },
          // Daily sales are typed here; it needs the Rota module, not Finance.
          {
            key: "takings",
            path: "/rota/takings",
            show: (g) => g.modules.has("rota") && g.can("takings.manage"),
          },
          {
            key: "financeCount",
            path: "/finance/count",
            show: (g) => g.modules.has("finance") && g.can("finance.count_till"),
          },
          {
            key: "financeSendBill",
            path: "/finance/send-bill",
            show: (g) => g.modules.has("finance") && g.can("finance.send_bill"),
          },
          { key: "financeCapex", path: "/finance/capex", show: capex },
          { key: "financeKey", path: "/finance/key-figures", show: finance },
          {
            key: "financeSetup",
            path: "/finance/setup",
            show: (g) => finance(g) && g.can("finance.manage"),
            inside: FINANCE_SETUP,
          },
          {
            key: "financeSetup",
            path: "/finance/sales",
            show: (g) => finance(g) && !g.can("finance.manage"),
            inside: FINANCE_SETUP,
          },
        ],
      },
    ],
  },
  {
    key: "safety",
    columns: [
      {
        key: "food",
        pages: [
          { key: "foodSafety", path: "/food-safety" },
          {
            key: "cleaning",
            path: "/food-safety/cleaning",
            show: (g) => g.modules.has("food_safety"),
          },
          {
            key: "deliveryChecks",
            path: "/food-safety/deliveries",
            show: (g) => g.modules.has("food_safety"),
          },
          { key: "haccp", path: "/food-safety/haccp" },
          { key: "approvedSuppliers", path: "/food-safety/suppliers" },
          {
            key: "records",
            path: "/food-safety/records",
            show: (g) => g.modules.has("food_safety") && g.can("food_safety.manage"),
          },
        ],
      },
      {
        key: "audits",
        pages: [
          { key: "audits", path: "/audits" },
          { key: "auditActions", path: "/audits/actions", show: (g) => g.modules.has("audits") },
        ],
      },
      {
        key: "law",
        pages: [
          { key: "regulatory", path: "/regulatory" },
          {
            key: "licences",
            path: "/regulatory/licences",
            show: (g) => g.modules.has("regulatory_intelligence") && g.can("regulatory.view"),
          },
          {
            key: "martynsLaw",
            path: "/regulatory/martyns-law",
            show: (g) => g.modules.has("regulatory_intelligence") && g.can("regulatory.protect"),
          },
        ],
      },
    ],
  },
  {
    key: "reports",
    columns: [
      {
        key: "reports",
        heading: false,
        pages: [
          { key: "reports", path: "/reports" },
          {
            key: "performance",
            path: "/reports/performance",
            show: (g) => g.modules.has("reporting") && g.can("reports.view"),
          },
          {
            key: "workforceReports",
            path: "/staff/reports",
            show: (g) => g.modules.has("staff") && g.workforceReports,
          },
        ],
      },
    ],
  },
];

const ICON: Record<MenuKey, string> = {
  operations: "operations",
  fnb: "fnb",
  events: "events",
  rooms: "rooms",
  spa: "spa",
  people: "people",
  finance: "finance",
  safety: "safety",
  reports: "intelligence",
};

/** Every address the menus can offer, under the workspace. */
export const MENU_ADDRESSES: readonly string[] = MAP.flatMap((m) =>
  m.columns.flatMap((c) =>
    c.pages.flatMap((p) => [p.path, ...(p.inside ?? []).map((i) => i.path)]),
  ),
);

/** The person's menus in order. Menus and columns with nothing in them are left out. */
export function buildMenus(input: {
  base: string;
  model: NavModel;
  gate: MenuGate;
  /** The pages that fit someone limited to their departments (core/department-menu.ts). */
  scope: ReadonlySet<string> | null;
  /** Words under `app.menus`: `names.<menu>`, `columns.<column>`, `pages.<page>`. */
  t: (key: string) => string;
}): Menu[] {
  const { base, gate, scope, t } = input;
  const inModel = new Map(flattenNav(input.model).map((i) => [i.href, i]));
  return MAP.map((menu) => ({
    key: menu.key,
    label: t(`names.${menu.key}`),
    columns: menu.columns
      .map((column) => ({
        key: column.key,
        label: column.heading === false ? null : t(`columns.${column.key}`),
        pages: column.pages.flatMap((page): NavItem[] => {
          const label = t(`pages.${page.key}`);
          if (page.show) {
            if (!page.show(gate) || (scope && !scope.has(page.path))) return [];
            const inside = page.inside?.map((i) => ({
              page: i.key,
              href: base + i.path,
              label: t(`pages.${i.key}`),
              icon: ICON[menu.key],
            }));
            return [
              {
                page: page.key,
                href: base + page.path,
                label,
                icon: ICON[menu.key],
                ...(inside ? { inside, match: inside.map((i) => i.href) } : {}),
              },
            ];
          }
          const found = inModel.get(base + page.path);
          return found ? [{ ...found, page: page.key, label }] : [];
        }),
      }))
      .filter((c) => c.pages.length > 0),
  })).filter((m) => m.columns.length > 0);
}

export const menuPagesOf = (menu: Menu): NavItem[] => menu.columns.flatMap((c) => c.pages);

/**
 * The menu and page an address belongs to, or null outside the menus. The longest address wins,
 * so /stock/waste/new is Waste, not Stock & ordering.
 */
export function menuFor(menus: Menu[], pathname: string): { menu: Menu; page: NavItem } | null {
  let best: { menu: Menu; page: NavItem } | null = null;
  for (const menu of menus)
    for (const page of menuPagesOf(menu)) {
      // Which sibling owns the address is decided here by length, not by each item's `exclude`.
      const own = { href: page.href, label: page.label, icon: page.icon, match: page.match };
      if (isNavItemActive(own, pathname) && (!best || page.href.length > best.page.href.length))
        best = { menu, page };
    }
  return best;
}

/** The menu each area page (`/areas/<slug>`) belongs to, by the slug's area. */
const MENU_OF_AREA: Partial<Record<keyof typeof AREA_SLUGS, MenuKey>> = {
  briefing: "operations",
  operations: "operations",
  fnb: "fnb",
  rooms: "rooms",
  people: "people",
  finance: "people",
  safety: "safety",
  maintenance: "operations",
  intelligence: "reports",
};

/** The menu to underline for an address: an area page is in no menu, but it belongs to one. */
export function openMenuKey(menus: Menu[], pathname: string): MenuKey | null {
  const slug = /^\/app\/[^/]+\/areas\/([^/]+)\/?$/.exec(pathname)?.[1];
  if (!slug) return menuFor(menus, pathname)?.menu.key ?? null;
  const area = (Object.keys(AREA_SLUGS) as (keyof typeof AREA_SLUGS)[]).find(
    (k) => AREA_SLUGS[k] === slug,
  );
  // Without Finance's own pages that area holds labour and pay, which are in HR & Payroll.
  if (area === "finance" && menus.flatMap(menuPagesOf).some((p) => p.page === "finance"))
    return "finance";
  return (area && MENU_OF_AREA[area]) ?? null;
}

/** Properties, Settings, Integrations and Help: the foot of All pages and of the phone's Menu. */
export function settingsLinks(input: {
  base: string;
  model: Pick<NavModel, "footer">;
  gate: Pick<MenuGate, "modules" | "can">;
  /** The word for Integrations. */
  label: string;
}): NavItem[] {
  const { base, model, gate } = input;
  const integrations =
    (gate.modules.has("pms") && gate.can("pms.manage")) || gate.can("integrations.manage");
  const at = model.footer.findIndex((i) => i.external);
  const end = at < 0 ? model.footer.length : at;
  return [
    ...model.footer.slice(0, end),
    ...(integrations
      ? [{ href: `${base}/settings/integrations`, label: input.label, icon: "settings" }]
      : []),
    ...model.footer.slice(end),
  ];
}

/**
 * The search box's pages: Home, My work and the others outside the menus first, then each menu's
 * pages with the menu's name (so a menu's name finds its pages), then the settings.
 */
export function menuJumpPages(input: {
  menus: Menu[];
  settings: NavItem[];
  /** Every page the person has. */
  pages: NavItem[];
  settingsLabel: string;
}): JumpItem[] {
  const group = new Map<string, string>();
  for (const menu of input.menus)
    for (const page of menuPagesOf(menu))
      for (const p of [page, ...(page.inside ?? [])]) group.set(p.href, menu.label);
  for (const page of input.settings) group.set(page.href, input.settingsLabel);
  return input.pages.map((p) => ({ label: p.label, href: p.href, group: group.get(p.href) }));
}

/**
 * Every page once, for search and All pages: Home and the others outside the menus, the menus'
 * pages, the settings. A page in the menus always has the menus' name. Pure.
 */
export function pagesOnce(input: {
  home: NavItem;
  nav: readonly NavItem[];
  menus: readonly Menu[];
  settings: readonly NavItem[];
}): NavItem[] {
  const { home, nav, menus, settings } = input;
  const own = menus.flatMap(menuPagesOf);
  return [
    home,
    ...nav.map((p) => {
      const label = own.find((q) => q.href === p.href)?.label;
      return label ? { ...p, label } : p;
    }),
    // The page inside Finance settings has its own name; the menu's entry may open the same address.
    ...own.flatMap((p) => [...(p.inside ?? []), p]),
    ...settings.filter((p) => !p.external),
  ].filter((p, i, all) => all.findIndex((q) => q.href === p.href) === i);
}
