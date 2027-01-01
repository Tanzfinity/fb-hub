import "server-only";
import type { WorkArea } from "@/core/department-limits";
import type { ExportKind } from "@/core/export-audit";
import type { PermissionKey } from "@/core/permissions";
import type { Workspace } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import type { ReportFile } from "@/lib/report-file/model";
import type { BuildContext } from "./context";

export type ReportGroupKey =
  "operations" | "foodSafety" | "people" | "rotaTime" | "pay" | "finance";

/** One report: who may see it, what it covers and how it is built (screen and file alike). */
export type ReportDef = {
  key: string;
  group: ReportGroupKey;
  /** Audit-log kind for downloads (log_export checks the same rule again). */
  exportKind: ExportKind;
  /** False for the current state (allergen chart, certificates). */
  usesPeriod: boolean;
  /** The longest period in days that its figures can be asked for at once (the database refuses more). Any year is fine. */
  maxDays?: number;
  /** False for business-wide reports (allergen chart): no property picker. */
  scoped?: false;
  /** Needs a two-step (aal2) session; without one the row is locked and says how to turn it on. */
  pay?: true;
  /** The hub shows no problem count: working this report out only for a number would be slow. */
  uncounted?: true;
  /**
   * Whose work it is: shown only for the properties where that is this person's (reportAccess).
   * Without one, the figures are the person's own reach already, or have no department.
   */
  area?: WorkArea;
  allowed: (ws: Workspace) => boolean;
  build: (ctx: BuildContext) => Promise<ReportFile>;
};

const can = (ws: Workspace, key: PermissionKey) => ws.permissions.has(key);
const mod = (ws: Workspace, key: Parameters<Workspace["enabledModules"]["has"]>[0]) =>
  ws.enabledModules.has(key);
const ops = (ws: Workspace) => mod(ws, "reporting") && can(ws, "reports.view");
const pay = (ws: Workspace) =>
  mod(ws, "hr_pay") && mod(ws, "time_attendance") && can(ws, "pay.manage");

/** Every report, in hub order. Builders load lazily so a page only pulls in what it shows. */
export const REPORTS: ReportDef[] = [
  {
    key: "operations",
    group: "operations",
    exportKind: "operations",
    usesPeriod: true,
    allowed: ops,
    build: async (c) => (await import("./operations")).buildOperations(c),
  },
  {
    key: "checklists",
    group: "operations",
    exportKind: "operations",
    usesPeriod: true,
    allowed: (ws) => ops(ws) && mod(ws, "daily_operations"),
    build: async (c) => (await import("./ops-detail")).buildChecklists(c),
  },
  {
    key: "tasks",
    group: "operations",
    exportKind: "operations",
    usesPeriod: true,
    allowed: (ws) => ops(ws) && mod(ws, "tasks"),
    build: async (c) => (await import("./ops-detail")).buildTasks(c),
  },
  {
    key: "issues",
    group: "operations",
    exportKind: "operations",
    usesPeriod: true,
    allowed: (ws) => ops(ws) && mod(ws, "incidents"),
    build: async (c) => (await import("./ops-detail")).buildIssues(c),
  },
  {
    key: "handovers",
    group: "operations",
    exportKind: "operations",
    usesPeriod: true,
    allowed: (ws) => ops(ws) && (mod(ws, "handovers") || mod(ws, "briefings")),
    build: async (c) => (await import("./ops-detail")).buildHandovers(c),
  },
  {
    key: "maintenance",
    area: "maintenance",
    group: "operations",
    exportKind: "maintenance",
    usesPeriod: true,
    allowed: (ws) => mod(ws, "maintenance") && can(ws, "maintenance.manage"),
    build: async (c) => (await import("./module-detail")).buildMaintenance(c),
  },
  {
    key: "audits",
    group: "operations",
    exportKind: "audits",
    usesPeriod: true,
    allowed: (ws) => mod(ws, "audits") && can(ws, "audits.manage"),
    build: async (c) => (await import("./module-detail")).buildAudits(c),
  },
  {
    key: "housekeeping",
    area: "housekeeping",
    group: "operations",
    exportKind: "housekeeping",
    usesPeriod: true,
    allowed: (ws) => mod(ws, "housekeeping") && can(ws, "housekeeping.manage"),
    build: async (c) => (await import("./module-detail")).buildHousekeeping(c),
  },
  {
    key: "spa",
    area: "spa",
    group: "operations",
    exportKind: "spa",
    usesPeriod: true,
    maxDays: 366,
    allowed: (ws) => mod(ws, "spa") && can(ws, "spa.manage"),
    build: async (c) => (await import("./module-detail")).buildSpa(c),
  },
  {
    key: "dish-costing",
    area: "stock",
    group: "operations",
    exportKind: "dish_costing",
    usesPeriod: false,
    allowed: (ws) => mod(ws, "stock") && mod(ws, "allergens") && can(ws, "stock.manage"),
    build: async (c) => (await import("./costing")).buildDishCosting(c),
  },
  {
    key: "events",
    area: "events",
    group: "operations",
    exportKind: "events",
    usesPeriod: true,
    allowed: (ws) => mod(ws, "events") && can(ws, "events.manage"),
    build: async (c) => (await import("./module-detail")).buildEvents(c),
  },
  {
    key: "stock",
    area: "stock",
    group: "operations",
    exportKind: "stock",
    usesPeriod: true,
    allowed: (ws) => mod(ws, "stock") && can(ws, "stock.manage"),
    build: async (c) => (await import("./module-detail")).buildStock(c),
  },
  {
    key: "food-safety",
    group: "foodSafety",
    exportKind: "operations",
    usesPeriod: true,
    allowed: (ws) => ops(ws) && mod(ws, "food_safety"),
    build: async (c) => (await import("./food-safety")).buildFoodSafety(c),
  },
  {
    key: "allergens",
    group: "foodSafety",
    exportKind: "allergens",
    usesPeriod: false,
    scoped: false,
    allowed: (ws) => mod(ws, "allergens"),
    build: async (c) => (await import("./allergens")).buildAllergens(c),
  },
  {
    key: "temperature-log",
    group: "foodSafety",
    exportKind: "operations",
    usesPeriod: true,
    allowed: (ws) => ops(ws) && mod(ws, "food_safety"),
    build: async (c) => (await import("./food-detail")).buildTemperatureLog(c),
  },
  {
    key: "delivery-checks",
    group: "foodSafety",
    exportKind: "operations",
    usesPeriod: true,
    allowed: (ws) => ops(ws) && mod(ws, "food_safety"),
    build: async (c) => (await import("./food-detail")).buildDeliveryChecks(c),
  },
  {
    key: "haccp-suppliers",
    group: "foodSafety",
    exportKind: "haccp",
    usesPeriod: true,
    maxDays: 366,
    allowed: (ws) =>
      mod(ws, "food_safety") && (can(ws, "food_safety.record") || can(ws, "food_safety.manage")),
    build: async (c) => (await import("./haccp")).buildHaccpSuppliers(c),
  },
  {
    key: "cleaning",
    group: "foodSafety",
    exportKind: "operations",
    usesPeriod: true,
    allowed: (ws) => ops(ws) && mod(ws, "food_safety"),
    build: async (c) => (await import("./food-detail")).buildCleaning(c),
  },
  {
    key: "corrective-actions",
    group: "foodSafety",
    exportKind: "operations",
    usesPeriod: true,
    allowed: (ws) => ops(ws) && (mod(ws, "daily_operations") || mod(ws, "food_safety")),
    build: async (c) => (await import("./ops-detail")).buildCorrectiveActions(c),
  },
  {
    key: "attendance",
    group: "people",
    exportKind: "workforce",
    usesPeriod: true,
    maxDays: 92,
    allowed: (ws) =>
      mod(ws, "staff") &&
      ((mod(ws, "time_attendance") && can(ws, "time.manage")) ||
        (mod(ws, "rota") && can(ws, "rota.manage"))),
    build: async (c) => (await import("./attendance")).buildAttendance(c),
  },
  {
    key: "certificates",
    group: "people",
    exportKind: "competency",
    usesPeriod: false,
    allowed: (ws) => mod(ws, "staff") && can(ws, "staff.view"),
    build: async (c) => (await import("./certificates")).buildCertificates(c),
  },
  {
    key: "leave-sickness",
    group: "people",
    exportKind: "leave",
    usesPeriod: true,
    maxDays: 366,
    scoped: false,
    allowed: (ws) => mod(ws, "rota") && can(ws, "rota.manage"),
    build: async (c) => (await import("./people-detail")).buildLeave(c),
  },
  {
    key: "rota",
    group: "rotaTime",
    exportKind: "rota",
    usesPeriod: true,
    allowed: (ws) => mod(ws, "rota") && can(ws, "rota.manage"),
    build: async (c) => (await import("./rota")).buildRota(c),
  },
  {
    key: "timesheets",
    group: "rotaTime",
    exportKind: "timesheets",
    usesPeriod: true,
    allowed: (ws) => mod(ws, "time_attendance") && can(ws, "time.manage"),
    build: async (c) => (await import("./timesheets")).buildTimesheets(c),
  },
  {
    key: "labour-budget",
    area: "rota_property",
    group: "rotaTime",
    exportKind: "labour_budget",
    usesPeriod: true,
    maxDays: 366,
    allowed: (ws) => mod(ws, "rota") && can(ws, "rota.manage"),
    build: async (c) => (await import("./people-detail")).buildLabourBudget(c),
  },
  {
    key: "payroll",
    group: "pay",
    exportKind: "payroll",
    usesPeriod: true,
    maxDays: 62,
    pay: true,
    allowed: pay,
    build: async (c) => (await import("./payroll")).buildPayroll(c),
  },
  {
    key: "labour-cost",
    group: "pay",
    exportKind: "labour_cost",
    usesPeriod: true,
    maxDays: 92,
    pay: true,
    allowed: pay,
    build: async (c) => (await import("./labour-cost")).buildLabourCost(c),
  },
  {
    key: "profit-and-loss",
    group: "finance",
    exportKind: "profit_loss",
    usesPeriod: true,
    pay: true,
    uncounted: true,
    allowed: (ws) => mod(ws, "finance") && can(ws, "finance.view"),
    build: async (c) => (await import("./finance")).buildProfitLoss(c),
  },
];

export const GROUPS: ReportGroupKey[] = [
  "operations",
  "foodSafety",
  "people",
  "rotaTime",
  "pay",
  "finance",
];

export function findReport(key: string): ReportDef | undefined {
  return REPORTS.find((r) => r.key === key);
}

/** May this person open and download it now? Pay also needs the two-step session. */
export function canOpen(ws: Workspace, def: ReportDef): boolean {
  return def.allowed(ws) && (!def.pay || twoStepOk(ws));
}
