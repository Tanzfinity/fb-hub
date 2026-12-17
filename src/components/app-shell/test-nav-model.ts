import type { PermissionKey } from "@/core/permissions";
import { navItemsFor, shapeNav, type NavGroupKey, type NavModel } from "./nav-model";

/** A module and permission mix for building a menu in tests. */
export type NavFixture = {
  modules: string[];
  perms: string[];
  frontline: boolean;
  approver: boolean;
  approvalsBadge?: number;
  seeSettings: boolean;
  reports?: boolean;
  regulatory?: boolean;
};

export const GROUP_LABELS: Record<NavGroupKey, string> = {
  briefing: "Daily Briefing",
  operations: "Operations",
  guests: "Guests & Front Office",
  fnb: "Food & Beverage",
  events: "Events",
  rooms: "Rooms & Housekeeping",
  spa: "Spa & Wellness",
  people: "People & Workforce",
  finance: "Finance & Commercial",
  safety: "Safety & Compliance",
  maintenance: "Maintenance & Facilities",
  marketing: "Marketing",
  intelligence: "Reports & Insights",
};

/** Builds the menu for a fixture at `/app/x`, with message keys as labels. */
export function buildNavFixture(
  f: NavFixture,
  groupLabels: Record<NavGroupKey, string> = GROUP_LABELS,
  opts?: { soon?: boolean },
): NavModel {
  const perms = new Set(f.perms);
  return shapeNav(
    navItemsFor({
      base: "/app/x",
      modules: new Set(f.modules),
      can: (p: PermissionKey) => perms.has(p),
      frontline: f.frontline,
      approver: f.approver,
      approvalsBadge: f.approvalsBadge,
      seeSettings: f.seeSettings,
      reports: f.reports,
      regulatory: f.regulatory,
      t: (k) => k,
    }),
    groupLabels,
    opts,
  );
}

export const ALL_MODULES = [
  "tasks",
  "daily_operations",
  "briefings",
  "incidents",
  "handovers",
  "food_safety",
  "allergens",
  "audits",
  "rota",
  "time_attendance",
  "staff",
  "maintenance",
  "stock",
  "events",
  "sop_library",
  "assistant",
  "reporting",
];

/** The six module and permission mixes from the navy redesign plan (N2.1). */
export const NAV_FIXTURES = {
  "(a) everything on, owner": {
    modules: ALL_MODULES,
    perms: [
      "audits.manage",
      "stock.manage",
      "time.clock",
      "time.manage",
      "assistant.manage",
      "reports.view",
      "locations.manage",
    ],
    frontline: false,
    approver: true,
    approvalsBadge: 13,
    seeSettings: true,
  },
  "(b) frontline staff with a few modules": {
    modules: [
      "tasks",
      "daily_operations",
      "briefings",
      "rota",
      "time_attendance",
      "allergens",
      "sop_library",
      "assistant",
      "stock",
    ],
    perms: ["time.clock", "assistant.ask", "stock.count"],
    frontline: true,
    approver: false,
    seeSettings: false,
  },
  "(c) events on, no events permission": {
    modules: ["events", "rota"],
    perms: [],
    frontline: false,
    approver: false,
    seeSettings: false,
  },
  "(d) time_attendance without rota": {
    modules: ["time_attendance", "staff"],
    perms: ["time.clock", "time.manage"],
    frontline: false,
    approver: true,
    seeSettings: true,
  },
  "(e) one module only": {
    modules: ["daily_operations"],
    perms: [],
    frontline: false,
    approver: false,
    seeSettings: false,
  },
  "(f) no optional modules (core only)": {
    modules: [],
    perms: ["locations.manage"],
    frontline: false,
    approver: true,
    seeSettings: true,
  },
} satisfies Record<string, NavFixture>;

/** A manager's menu with most modules on (test fixture for the sidebar and the rail). */
export const testNavModel = buildNavFixture({
  modules: [
    "tasks",
    "briefings",
    "incidents",
    "food_safety",
    "allergens",
    "rota",
    "time_attendance",
    "staff",
    "reporting",
    "maintenance",
    "audits",
  ],
  perms: ["time.clock", "time.manage", "reports.view", "locations.manage"],
  frontline: false,
  approver: true,
  approvalsBadge: 13,
  seeSettings: true,
});
