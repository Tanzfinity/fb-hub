import type { PermissionKey } from "@/core/permissions";
import type { Workspace } from "@/core/tenancy";
import { twoStepOk } from "./two-step";
import type { ReportFormat } from "@/lib/report-file/model";

/**
 * The Reports hub: which report cards this person sees, grouped by what they are trying to do.
 * Each card's rule is its download route's own rule (module, permission, two-step sign-in), so
 * the hub never offers what the route would refuse. The routes check again on every request.
 *
 * Pay (owner, 10/12/2026): shown to people with pay permission; without a two-step (aal2)
 * session the cards are locked (no download links) and say how to turn it on.
 */
export type ReportGroupKey =
  "operations" | "foodSafety" | "people" | "rotaTime" | "pay" | "finance";
export type ReportKey =
  | "operations"
  | "foodSafety"
  | "allergens"
  | "workforce"
  | "competency"
  | "rota"
  | "timesheets"
  | "payroll"
  | "labourCost"
  | "profitLoss";

export type ReportCard = {
  key: ReportKey;
  /** The report page that already exists. */
  open: string;
  /** One link per format, or null while locked. */
  downloads: Record<ReportFormat, string> | null;
  /** Uses the hub's period; the others use their own (a week, or current versions). */
  usesPeriod: boolean;
  /** Pay card without two-step sign-in. */
  locked: boolean;
};
export type ReportGroup = { key: ReportGroupKey; cards: ReportCard[] };

const FORMATS: ReportFormat[] = ["xlsx", "csv", "pdf"];

type Def = {
  key: ReportKey;
  group: ReportGroupKey;
  open: string;
  download: string;
  /** Query for the period: "ops" (period=custom&from&to), "range" (from&to) or none. */
  period?: "ops" | "range";
  pay?: true;
  allowed: (ws: Workspace) => boolean;
};

const can = (ws: Workspace, key: PermissionKey) => ws.permissions.has(key);
const ops = (ws: Workspace) => ws.enabledModules.has("reporting") && can(ws, "reports.view");
const pay = (ws: Workspace) =>
  ws.enabledModules.has("hr_pay") &&
  ws.enabledModules.has("time_attendance") &&
  can(ws, "pay.manage");

const DEFS: Def[] = [
  {
    key: "operations",
    group: "operations",
    open: "reports/summary",
    download: "reports/export",
    period: "ops",
    allowed: ops,
  },
  {
    key: "foodSafety",
    group: "foodSafety",
    open: "reports/summary?tab=food",
    download: "reports/export",
    period: "ops",
    allowed: (ws) => ops(ws) && ws.enabledModules.has("food_safety"),
  },
  {
    key: "allergens",
    group: "foodSafety",
    open: "allergens/chart",
    download: "allergens/chart/export",
    allowed: (ws) => ws.enabledModules.has("allergens"),
  },
  {
    key: "workforce",
    group: "people",
    open: "staff/reports",
    download: "staff/reports/export",
    period: "range",
    // Same rule as workforceReportAccess(): attendance or training.
    allowed: (ws) =>
      ws.enabledModules.has("staff") &&
      ((ws.enabledModules.has("time_attendance") && can(ws, "time.manage")) ||
        (ws.enabledModules.has("rota") && can(ws, "rota.manage"))),
  },
  {
    key: "competency",
    group: "people",
    open: "staff/competency",
    download: "staff/competency/export",
    allowed: (ws) => ws.enabledModules.has("staff") && can(ws, "staff.view"),
  },
  {
    key: "rota",
    group: "rotaTime",
    open: "rota",
    download: "rota/export",
    allowed: (ws) => ws.enabledModules.has("rota") && can(ws, "rota.manage"),
  },
  {
    key: "timesheets",
    group: "rotaTime",
    open: "rota/timesheets",
    download: "rota/timesheets/export",
    allowed: (ws) => ws.enabledModules.has("time_attendance") && can(ws, "time.manage"),
  },
  {
    key: "payroll",
    group: "pay",
    open: "staff/pay",
    download: "staff/pay/export",
    period: "range",
    pay: true,
    allowed: pay,
  },
  {
    key: "labourCost",
    group: "pay",
    open: "staff/reports?report=cost",
    download: "staff/reports/labour-cost/export",
    period: "range",
    pay: true,
    allowed: pay,
  },
  {
    key: "profitLoss",
    group: "finance",
    open: "reports/profit-and-loss",
    download: "reports/profit-and-loss/download",
    period: "ops",
    pay: true,
    allowed: (ws) => ws.enabledModules.has("finance") && can(ws, "finance.view"),
  },
];

const GROUPS: ReportGroupKey[] = [
  "operations",
  "foodSafety",
  "people",
  "rotaTime",
  "pay",
  "finance",
];

export function reportCatalogue(
  ws: Workspace,
  period: { from: string; to: string },
): ReportGroup[] {
  const base = `/app/${ws.organisation.slug}`;
  const range = `from=${period.from}&to=${period.to}`;
  const cards = DEFS.filter((d) => d.allowed(ws)).map(
    (d): ReportCard & { group: ReportGroupKey } => {
      const locked = !!d.pay && !twoStepOk(ws);
      const query =
        d.period === "ops" ? `period=custom&${range}&` : d.period === "range" ? `${range}&` : "";
      return {
        key: d.key,
        group: d.group,
        open: `${base}/${d.open}`,
        downloads: locked
          ? null
          : (Object.fromEntries(
              FORMATS.map((f) => [f, `${base}/${d.download}?${query}format=${f}`]),
            ) as Record<ReportFormat, string>),
        usesPeriod: !!d.period,
        locked,
      };
    },
  );
  return GROUPS.map((key) => ({
    key,
    cards: cards
      .filter((c) => c.group === key)
      .map((c) => ({
        key: c.key,
        open: c.open,
        downloads: c.downloads,
        usesPeriod: c.usesPeriod,
        locked: c.locked,
      })),
  })).filter((g) => g.cards.length > 0);
}
