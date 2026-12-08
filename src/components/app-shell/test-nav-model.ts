import type { PermissionKey } from "@/core/permissions";
import { navItemsFor, shapeNav } from "./nav-model";

/** A manager's menu with most modules on (test fixture for the sidebar and the rail). */
export const testNavModel = shapeNav(
  navItemsFor({
    base: "/app/x",
    modules: new Set([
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
    ]),
    can: (p: PermissionKey) =>
      ["time.clock", "time.manage", "reports.view", "locations.manage"].includes(p),
    frontline: false,
    approver: true,
    approvalsBadge: 13,
    seeSettings: true,
    t: (k) => k,
  }),
  {
    briefing: "Briefing",
    operations: "Operations",
    people: "People",
    fnb: "F&B",
    rooms: "Rooms",
    safety: "Safety & Compliance",
  },
);
