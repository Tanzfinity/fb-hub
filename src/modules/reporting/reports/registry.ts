import "server-only";
import type { ExportKind } from "@/core/export-audit";
import type { PermissionKey } from "@/core/permissions";
import type { Workspace } from "@/core/tenancy";
import type { ReportFile } from "@/lib/report-file/model";
import type { BuildContext } from "./context";

export type ReportGroupKey = "operations" | "foodSafety" | "people" | "rotaTime" | "pay";

/** One report: who may see it, what it covers and how it is built (screen and file alike). */
export type ReportDef = {
  key: string;
  group: ReportGroupKey;
  /** Audit-log kind for downloads (log_export checks the same rule again). */
  exportKind: ExportKind;
  /** False for the current state (allergen chart, certificates). */
  usesPeriod: boolean;
  /** False for business-wide reports (allergen chart): no property picker. */
  scoped?: false;
  /** Pay reports: shown only with pay.manage and need a two-step (aal2) session. */
  pay?: true;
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
    key: "attendance",
    group: "people",
    exportKind: "workforce",
    usesPeriod: true,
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
    key: "payroll",
    group: "pay",
    exportKind: "payroll",
    usesPeriod: true,
    pay: true,
    allowed: pay,
    build: async (c) => (await import("./payroll")).buildPayroll(c),
  },
  {
    key: "labour-cost",
    group: "pay",
    exportKind: "labour_cost",
    usesPeriod: true,
    pay: true,
    allowed: pay,
    build: async (c) => (await import("./labour-cost")).buildLabourCost(c),
  },
];

export const GROUPS: ReportGroupKey[] = ["operations", "foodSafety", "people", "rotaTime", "pay"];

export function findReport(key: string): ReportDef | undefined {
  return REPORTS.find((r) => r.key === key);
}

/** May this person open and download it now? Pay also needs the two-step session. */
export function canOpen(ws: Workspace, def: ReportDef): boolean {
  return def.allowed(ws) && (!def.pay || ws.user.aal === "aal2");
}
