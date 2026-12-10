import { z } from "zod";
import { addDays, formatDate, formatDateTime } from "@/core/time";
import { departmentFilter } from "./policy";
import {
  createRegistry,
  defineTool,
  unwrap,
  type ToolContext,
  type ToolRegistry,
} from "./registry";

/**
 * The first read-only tool pack (Level 1, Recommend), over queries and database functions
 * that already exist. Each runs with the asking person's session, so RLS and the functions'
 * own checks decide what they can see; the tool adds its module and permission check on top
 * (see ./policy.ts). Results are small summaries, with display dates in London time so an
 * answer can quote them exactly, and source references for citations.
 *
 * Data minimisation: no HR & pay, no health. Incident descriptions are never read; the titles
 * of accident, guest and food safety reports, and of Action Centre items about people or
 * incidents, are withheld (shown by kind only), so no names or health details reach a model.
 */

const locationInput = z
  .object({
    locationId: z
      .uuid()
      .optional()
      .describe("A property id; leave out for the person's current property."),
  })
  .strict();

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function locationOf(ctx: ToolContext, input: { locationId?: string }) {
  return input.locationId ?? ctx.scope.locationId;
}

const today = (ctx: ToolContext) => ({ from: ctx.scope.today, to: ctx.scope.today });

type ActionRow = {
  kind: string;
  severity: number;
  title: string;
  detail: string;
  due_at: string | null;
  link: string;
  ref_id: string;
  location_id: string | null;
  snoozed_until: string | null;
};

/**
 * Action Centre kinds whose title or detail names a person or can describe someone's health
 * or an injury: incidents (any kind, accidents and guest illness included), leave, missed
 * clock-ins, claims, swaps, availability, timesheets and certificates. Their title and detail
 * are never passed on; the item is shown by its kind only (aiCore.maskedItems.<kind>).
 * Other titles (tasks, corrective actions, events, maintenance) are free text that can name
 * people, so the tool is labelled personal.
 */
export const MASKED_ACTION_KINDS: ReadonlySet<string> = new Set([
  "incident_open",
  "certificate_expiring",
  "qualification_missing",
  "qualification_expired",
  "clock_in_missing",
  "leave_pending",
  "claim_pending",
  "swap_pending",
  "availability_pending",
  "timesheets_to_approve",
]);

export const actionCentreTool = defineTool({
  name: "action_centre_items",
  description:
    "Open items in the Action Centre that this person can act on: overdue checks, failed temperatures, open issues, waiting approvals. Severity 1 is urgent. Snoozed items are left out. Items about people or incidents are shown by kind only (title null, masked true).",
  input: locationInput,
  modules: [],
  permission: "assistant.copilot",
  sensitivity: "personal",
  access: "read",
  maxLevel: 1,
  minLevel: "department",
  departmentScoped: false,
  async run(ctx, input) {
    const loc = locationOf(ctx, input);
    // action_centre(): the Action Centre as the person sees it (raised priority, snoozes).
    const rows = unwrap(
      await ctx.db.rpc("action_centre", { p_org: ctx.scope.organisationId }),
    ) as unknown as ActionRow[];
    const now = Date.now();
    const items = rows
      .filter((i) => !loc || !i.location_id || i.location_id === loc)
      .filter((i) => !i.snoozed_until || Date.parse(i.snoozed_until) <= now)
      .sort(
        (a, b) =>
          a.severity - b.severity ||
          (a.due_at ?? "").localeCompare(b.due_at ?? "") ||
          a.kind.localeCompare(b.kind) ||
          a.ref_id.localeCompare(b.ref_id),
      );
    return {
      data: {
        open_items: items.length,
        urgent_items: items.filter((i) => i.severity === 1).length,
        items: items.slice(0, 10).map((i) => {
          const masked = MASKED_ACTION_KINDS.has(i.kind);
          return {
            kind: i.kind,
            severity: i.severity,
            title: masked ? null : i.title,
            detail: masked ? null : i.detail,
            masked,
            due: i.due_at ? formatDateTime(i.due_at) : null,
            link: i.link,
          };
        }),
      },
      sources: [
        {
          kind: "function",
          name: "action_items",
          period: today(ctx),
          locationId: loc,
          rows: items.length,
          path: "/actions",
        },
      ],
    };
  },
});

type ChecklistRow = {
  template_name: string;
  category: string;
  location_id: string;
  location_name: string;
  due_time: string | null;
  run_status: string | null;
  is_overdue: boolean;
};

export const checklistsTodayTool = defineTool({
  name: "checklists_today",
  description:
    "Today's checklists (opening, closing, food safety and others) for this person's properties: how many are completed, in progress, not started and overdue.",
  input: locationInput,
  modules: ["daily_operations"],
  permission: "checklists.complete",
  sensitivity: "operational",
  access: "read",
  maxLevel: 1,
  minLevel: "staff",
  departmentScoped: false,
  async run(ctx, input) {
    const loc = locationOf(ctx, input);
    const rows = (
      unwrap(
        await ctx.db.rpc("todays_checklists", { p_organisation_id: ctx.scope.organisationId }),
      ) as ChecklistRow[]
    ).filter((r) => !loc || r.location_id === loc);
    const completed = rows.filter((r) => r.run_status === "completed").length;
    const inProgress = rows.filter((r) => r.run_status && r.run_status !== "completed").length;
    const overdue = rows.filter((r) => r.is_overdue);
    return {
      data: {
        checklists_due: rows.length,
        completed,
        in_progress: inProgress,
        not_started: rows.length - completed - inProgress,
        overdue: overdue.length,
        overdue_checklists: overdue.slice(0, 10).map((r) => ({
          name: r.template_name,
          category: r.category,
          property: r.location_name,
          due_time: r.due_time ? r.due_time.slice(0, 5) : null,
        })),
      },
      sources: [
        {
          kind: "function",
          name: "todays_checklists",
          period: today(ctx),
          locationId: loc,
          rows: rows.length,
          path: "/checklists",
        },
      ],
    };
  },
});

type FoodSafetyRow = {
  location_id: string;
  name: string;
  readings: number;
  out_of_range: number;
  cleaning_due: number;
  cleaning_done: number;
  cleaning_missed: number;
  deliveries: number;
  deliveries_rejected: number;
  incidents_open: number;
};

export const foodSafetyTodayTool = defineTool({
  name: "food_safety_today",
  description:
    "Today's food safety records per property: temperature readings and how many were out of range, cleaning tasks done or missed, deliveries rejected and open food safety issues. A summary of records, not a compliance rating.",
  input: locationInput,
  modules: ["reporting", "food_safety"],
  permission: "reports.view",
  sensitivity: "operational",
  access: "read",
  maxLevel: 1,
  minLevel: "department",
  departmentScoped: false,
  async run(ctx, input) {
    const loc = locationOf(ctx, input);
    const rows = unwrap(
      await ctx.db.rpc("report_food_safety", {
        p_org: ctx.scope.organisationId,
        p_from: ctx.scope.today,
        p_to: ctx.scope.today,
        p_location: loc,
      }),
    ) as unknown as FoodSafetyRow[];
    return {
      data: {
        date: formatDate(ctx.scope.today),
        properties: rows.map((r) => ({
          property: r.name,
          temperature_readings: r.readings,
          out_of_range: r.out_of_range,
          cleaning_due: r.cleaning_due,
          cleaning_done: r.cleaning_done,
          cleaning_missed: r.cleaning_missed,
          deliveries: r.deliveries,
          deliveries_rejected: r.deliveries_rejected,
          food_safety_issues_open: r.incidents_open,
        })),
      },
      sources: [
        {
          kind: "function",
          name: "report_food_safety",
          period: today(ctx),
          locationId: loc,
          rows: rows.length,
          path: "/food-safety",
        },
      ],
    };
  },
});

const PRIORITY_ORDER: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3 };

export const maintenanceOpenTool = defineTool({
  name: "maintenance_open_jobs",
  description:
    "Open maintenance jobs (reported, assigned or waiting) this person can see, with priority and due date.",
  input: locationInput,
  modules: ["maintenance"],
  permission: "maintenance.report",
  sensitivity: "operational",
  access: "read",
  maxLevel: 1,
  minLevel: "staff",
  departmentScoped: false,
  async run(ctx, input) {
    const loc = locationOf(ctx, input);
    let q = ctx.db
      .from("mt_jobs")
      .select("id, title, priority, status, due_on, location_id, reported_at")
      .eq("organisation_id", ctx.scope.organisationId)
      .in("status", ["reported", "assigned", "waiting"])
      .order("reported_at")
      .order("id")
      .limit(1000);
    if (loc) q = q.eq("location_id", loc);
    const rows = unwrap(await q) as {
      title: string;
      priority: string;
      status: string;
      due_on: string | null;
      reported_at: string;
    }[];
    const overdue = rows.filter((r) => r.due_on && r.due_on < ctx.scope.today);
    const sorted = [...rows].sort(
      (a, b) =>
        (PRIORITY_ORDER[a.priority] ?? 9) - (PRIORITY_ORDER[b.priority] ?? 9) ||
        (a.due_on ?? "9999").localeCompare(b.due_on ?? "9999"),
    );
    return {
      data: {
        open_jobs: rows.length,
        urgent_jobs: rows.filter((r) => r.priority === "urgent").length,
        overdue_jobs: overdue.length,
        jobs: sorted.slice(0, 10).map((r) => ({
          title: r.title,
          priority: r.priority,
          status: r.status,
          due: r.due_on ? formatDate(r.due_on) : null,
          reported: formatDate(r.reported_at),
        })),
      },
      sources: [
        {
          kind: "table",
          name: "mt_jobs",
          period: null,
          locationId: loc,
          rows: rows.length,
          path: "/maintenance",
        },
      ],
    };
  },
});

export const certificatesExpiringTool = defineTool({
  name: "certificates_expiring",
  description:
    "Staff certificates (for example food hygiene or first aid) that have expired or expire within the next number of days, with the person's name. Personal data: use only to plan renewals.",
  input: z
    .object({
      days: z.number().int().min(1).max(90).default(30).describe("Look-ahead in days, 1 to 90."),
    })
    .strict(),
  modules: ["staff"],
  permission: "staff.view",
  sensitivity: "personal",
  access: "read",
  maxLevel: 1,
  minLevel: "management",
  departmentScoped: false,
  async run(ctx, input) {
    const until = addDays(ctx.scope.today, input.days);
    const certs = unwrap(
      await ctx.db
        .from("certificates")
        .select("id, membership_id, name, expires_on")
        .eq("organisation_id", ctx.scope.organisationId)
        .not("expires_on", "is", null)
        .lte("expires_on", until)
        .gte("expires_on", addDays(ctx.scope.today, -90))
        .order("expires_on")
        .order("id")
        .limit(200),
    ) as { membership_id: string; name: string; expires_on: string }[];
    const memberIds = [...new Set(certs.map((c) => c.membership_id))];
    const names = new Map<string, string>();
    if (memberIds.length) {
      const members = unwrap(
        await ctx.db.from("memberships").select("id, user_id").in("id", memberIds),
      ) as { id: string; user_id: string }[];
      const userIds = [...new Set(members.map((m) => m.user_id))];
      const profiles = userIds.length
        ? (unwrap(
            await ctx.db.from("profiles").select("id, full_name, preferred_name").in("id", userIds),
          ) as { id: string; full_name: string | null; preferred_name: string | null }[])
        : [];
      const byUser = new Map(profiles.map((p) => [p.id, p.preferred_name || p.full_name || ""]));
      for (const m of members) names.set(m.id, byUser.get(m.user_id) ?? "");
    }
    const expired = certs.filter((c) => c.expires_on < ctx.scope.today);
    return {
      data: {
        look_ahead_days: input.days,
        expired: expired.length,
        expiring_soon: certs.length - expired.length,
        certificates: certs.slice(0, 20).map((c) => ({
          person: names.get(c.membership_id) || "A team member",
          certificate: c.name,
          expires: formatDate(c.expires_on),
          expired: c.expires_on < ctx.scope.today,
        })),
      },
      sources: [
        {
          kind: "table",
          name: "certificates",
          period: { from: ctx.scope.today, to: until },
          locationId: null,
          rows: certs.length,
          path: "/staff/reports",
        },
      ],
    };
  },
});

type LabourRow = {
  location_id: string;
  name: string;
  planned_minutes: number;
  training_minutes: number;
  open_shifts: number;
  worked_minutes: number | null;
  budget_hours: number | null;
  forecast_covers: number | null;
};

const hours = (minutes: number | null | undefined) =>
  minutes === null || minutes === undefined ? null : Math.round((minutes / 60) * 10) / 10;

export const labourSummaryTool = defineTool({
  name: "labour_summary",
  description:
    "Rota and labour hours for a period (up to 31 days) per property: planned hours on the published rota, clocked hours, the hours budget, open shifts and forecast covers. Hours only; no pay or wage data.",
  input: z
    .object({
      from: z.string().regex(ISO_DATE).describe("First day, YYYY-MM-DD."),
      to: z.string().regex(ISO_DATE).describe("Last day, YYYY-MM-DD."),
      locationId: z.uuid().optional(),
    })
    .strict()
    .refine((v) => v.from <= v.to && v.to <= addDays(v.from, 30), {
      message: "Choose a period of 1 to 31 days.",
    }),
  modules: ["reporting", "rota"],
  permission: "reports.view",
  sensitivity: "operational",
  access: "read",
  maxLevel: 1,
  minLevel: "management",
  departmentScoped: false,
  async run(ctx, input) {
    const loc = locationOf(ctx, input);
    const rows = unwrap(
      await ctx.db.rpc("report_labour", {
        p_org: ctx.scope.organisationId,
        p_from: input.from,
        p_to: input.to,
        p_location: loc,
      }),
    ) as unknown as LabourRow[];
    return {
      data: {
        period: `${formatDate(input.from)} to ${formatDate(input.to)}`,
        properties: rows.map((r) => {
          const planned = hours(r.planned_minutes) ?? 0;
          const budget = r.budget_hours === null ? null : Number(r.budget_hours);
          return {
            property: r.name,
            planned_hours: planned,
            worked_hours: hours(r.worked_minutes),
            budget_hours: budget,
            // Calculated here so an answer never has to do arithmetic itself.
            planned_minus_budget_hours:
              budget === null ? null : Math.round((planned - budget) * 10) / 10,
            training_hours: hours(r.training_minutes),
            open_shifts: r.open_shifts,
            forecast_covers: r.forecast_covers,
          };
        }),
      },
      sources: [
        {
          kind: "function",
          name: "report_labour",
          period: { from: input.from, to: input.to },
          locationId: loc,
          rows: rows.length,
          path: "/reports/summary",
        },
      ],
    };
  },
});

export const approvalsWaitingTool = defineTool({
  name: "approvals_waiting",
  description:
    "How many requests (leave, shift swaps, timesheets and similar) are waiting for this person's approval.",
  input: z.object({}).strict(),
  modules: [],
  permission: "assistant.copilot",
  sensitivity: "operational",
  access: "read",
  maxLevel: 1,
  minLevel: "department",
  departmentScoped: false,
  async run(ctx) {
    const res = await ctx.db.rpc("approvals_count", { p_org: ctx.scope.organisationId });
    if (res.error) unwrap(res);
    const count = Number(res.data ?? 0);
    return {
      data: { approvals_waiting: count },
      sources: [
        {
          kind: "function",
          name: "approvals_count",
          period: today(ctx),
          locationId: null,
          rows: count,
          path: "/approvals",
        },
      ],
    };
  },
});

/**
 * Incident kinds whose titles can carry health information or name a person (shown by kind
 * only). Maintenance and stock reports keep their titles. The tool is labelled personal.
 */
export const MASKED_INCIDENT_KINDS: ReadonlySet<string> = new Set([
  "accident",
  "guest",
  "food_safety",
  "security",
  "other",
]);

export const incidentsOpenTool = defineTool({
  name: "incidents_open",
  description:
    "Open and in-progress issue and incident reports this person can see, with kind, severity and date. Descriptions are not included; accident, guest, food safety, security and other reports are shown by kind only (title null, masked true).",
  input: locationInput,
  modules: ["incidents"],
  permission: "incidents.report",
  sensitivity: "personal",
  access: "read",
  maxLevel: 1,
  minLevel: "staff",
  departmentScoped: true,
  async run(ctx, input) {
    const loc = locationOf(ctx, input);
    let q = ctx.db
      .from("incident_reports")
      .select("id, kind, severity, title, status, reported_at, location_id, department_id")
      .eq("organisation_id", ctx.scope.organisationId)
      .in("status", ["open", "in_progress"])
      .order("reported_at", { ascending: false })
      .order("id")
      .limit(1000);
    if (loc) q = q.eq("location_id", loc);
    // Department managers see their departments only (RLS applies the same rule).
    const allowed = departmentFilter(ctx.scope);
    const rows = (
      unwrap(await q) as {
        kind: string;
        severity: string;
        title: string;
        status: string;
        reported_at: string;
        department_id?: string | null;
      }[]
    ).filter((r) => allowed === null || !r.department_id || allowed.has(r.department_id));
    return {
      data: {
        open_incidents: rows.length,
        high_or_critical: rows.filter((r) => r.severity === "high" || r.severity === "critical")
          .length,
        incidents: rows.slice(0, 10).map((r) => ({
          // Accident, guest and food safety titles can describe an injury or someone's
          // illness or allergic reaction (health data): never passed on.
          title: MASKED_INCIDENT_KINDS.has(r.kind) ? null : r.title,
          masked: MASKED_INCIDENT_KINDS.has(r.kind),
          kind: r.kind,
          severity: r.severity,
          status: r.status,
          reported: formatDateTime(r.reported_at),
          // Checked and removed by the policy engine before the model sees it.
          department_id: r.department_id ?? null,
        })),
      },
      sources: [
        {
          kind: "table",
          name: "incident_reports",
          period: null,
          locationId: loc,
          rows: rows.length,
          path: "/issues",
        },
      ],
    };
  },
});

type HaccpVersionRow = {
  id: string;
  location_id: string;
  version_no: number;
  published_at: string;
  review_due_on: string;
};

type MonitoringRow = {
  expected: number;
  recorded: number;
  out_of_range: number;
  missed_cleaning: number;
  rejected_deliveries: number;
};

/** Gaps and problems in a CCP's monitoring: missed checks plus out-of-range or failed ones. */
function monitoringProblems(rows: MonitoringRow[]): number {
  return rows.reduce(
    (sum, r) =>
      sum +
      Math.max(r.expected - r.recorded, 0) +
      r.out_of_range +
      r.missed_cleaning +
      r.rejected_deliveries,
    0,
  );
}

export const haccpPlanStatusTool = defineTool({
  name: "haccp_plan_status",
  description:
    "Each property's HACCP plan: the published version, when it was published, when its review is due, how many critical control points it has and how many monitoring problems (missed checks, out-of-range readings, missed cleaning, rejected deliveries) the last 7 days show. A record of the plan, not a judgement that food is safe.",
  input: locationInput,
  modules: ["food_safety"],
  permission: "food_safety.record",
  sensitivity: "operational",
  access: "read",
  maxLevel: 1,
  minLevel: "department",
  departmentScoped: false,
  async run(ctx, input) {
    const org = ctx.scope.organisationId;
    const allLocations = ctx.scope.permissions.has("locations.access_all");
    const locations = (
      unwrap(
        await ctx.db
          .from("locations")
          .select("id, name")
          .eq("organisation_id", org)
          .order("name")
          .order("id")
          .limit(50),
      ) as { id: string; name: string }[]
    )
      .filter((l) => allLocations || ctx.scope.assignedLocationIds.has(l.id))
      .filter((l) => !input.locationId || l.id === input.locationId)
      .sort((a, b) => a.name.localeCompare(b.name, "en-GB") || a.id.localeCompare(b.id));
    const ids = locations.map((l) => l.id);
    const versions = ids.length
      ? (unwrap(
          await ctx.db
            .from("fs_haccp_versions")
            .select("id, location_id, version_no, published_at, review_due_on")
            .eq("organisation_id", org)
            .eq("status", "published")
            .in("location_id", ids),
        ) as HaccpVersionRow[])
      : [];
    const versionIds = versions.map((v) => v.id);
    const ccps = versionIds.length
      ? (unwrap(
          await ctx.db
            .from("fs_haccp_ccps")
            .select("id, version_id")
            .eq("organisation_id", org)
            .in("version_id", versionIds)
            .limit(1000),
        ) as { version_id: string }[])
      : [];
    const from = addDays(ctx.scope.today, -6);
    const monitoring = new Map(
      await Promise.all(
        versions.map(
          async (v) =>
            [
              v.id,
              monitoringProblems(
                unwrap(
                  await ctx.db.rpc("fs_haccp_ccp_monitoring", {
                    p_org: org,
                    p_version: v.id,
                    p_from: from,
                    p_to: ctx.scope.today,
                  }),
                ) as unknown as MonitoringRow[],
              ),
            ] as const,
        ),
      ),
    );
    const byLocation = new Map(versions.map((v) => [v.location_id, v]));
    return {
      data: {
        properties: locations.map((l) => {
          const v = byLocation.get(l.id);
          return {
            property: l.name,
            version_no: v?.version_no ?? null,
            published_on: v ? formatDate(v.published_at) : null,
            review_due: v ? formatDate(v.review_due_on) : null,
            review_overdue: v ? v.review_due_on < ctx.scope.today : false,
            ccps: v ? ccps.filter((c) => c.version_id === v.id).length : 0,
            monitoring_problems_7d: v ? (monitoring.get(v.id) ?? 0) : 0,
          };
        }),
      },
      sources: [
        {
          kind: "table",
          name: "fs_haccp_versions",
          period: { from, to: ctx.scope.today },
          locationId: input.locationId ?? null,
          rows: versions.length,
          path: "/food-safety/haccp",
        },
      ],
    };
  },
});

type SupplierCurrentRow = {
  supplier_id: string;
  name: string;
  status: string;
  review_due_on: string | null;
};

export const suppliersAttentionTool = defineTool({
  name: "suppliers_attention",
  description:
    "Suppliers that need a food safety manager's attention: how many are not yet assessed or suspended, approvals whose review is due within 30 days, supplier documents (certificates, insurance, specifications) that expire within 30 days, and deliveries accepted from unapproved suppliers in the last 30 days. Names businesses only.",
  input: z.object({}).strict(),
  modules: ["food_safety"],
  permission: "food_safety.manage",
  sensitivity: "operational",
  access: "read",
  maxLevel: 1,
  minLevel: "department",
  departmentScoped: false,
  async run(ctx) {
    const org = ctx.scope.organisationId;
    const until = addDays(ctx.scope.today, 30);
    const [suppliers, documents, deliveries] = await Promise.all([
      // Business names only: contact names, emails and phone numbers are never read.
      ctx.db
        .from("fs_supplier_current")
        .select("supplier_id, name, status, review_due_on")
        .eq("organisation_id", org)
        .is("archived_at", null)
        .order("name")
        .order("supplier_id")
        .limit(1000),
      ctx.db
        .from("fs_supplier_documents")
        .select("id, supplier_id, doc_type, expires_on")
        .eq("organisation_id", org)
        .not("expires_on", "is", null)
        .gte("expires_on", ctx.scope.today)
        .lte("expires_on", until)
        .order("expires_on")
        .order("id")
        .limit(200),
      ctx.db
        .from("fs_deliveries")
        .select("id")
        .eq("organisation_id", org)
        .not("unapproved_reason", "is", null)
        .gte("recorded_at", `${addDays(ctx.scope.today, -29)}T00:00:00Z`)
        .limit(1000),
    ]);
    const rows = (unwrap(suppliers) as SupplierCurrentRow[]).map((r) => ({
      supplier_id: r.supplier_id,
      name: r.name,
      status: r.status,
      review_due_on: r.review_due_on,
    }));
    const names = new Map(rows.map((r) => [r.supplier_id, r.name]));
    const docs = (
      unwrap(documents) as { supplier_id: string; doc_type: string; expires_on: string }[]
    ).filter((d) => names.has(d.supplier_id));
    const reviewDue = rows
      .filter(
        (r) =>
          (r.status === "approved" || r.status === "conditional") &&
          r.review_due_on !== null &&
          r.review_due_on <= until,
      )
      .sort((a, b) => (a.review_due_on! < b.review_due_on! ? -1 : 1));
    const unapproved = (unwrap(deliveries) as unknown[]).length;
    return {
      data: {
        not_assessed: rows.filter((r) => r.status === "not_assessed").length,
        suspended: rows.filter((r) => r.status === "suspended").length,
        review_due: reviewDue
          .slice(0, 20)
          .map((r) => ({ supplier: r.name, due: formatDate(r.review_due_on) })),
        documents_expiring: docs.slice(0, 20).map((d) => ({
          supplier: names.get(d.supplier_id)!,
          doc_type: d.doc_type,
          expires: formatDate(d.expires_on),
        })),
        unapproved_deliveries_30d: unapproved,
      },
      sources: [
        {
          kind: "table",
          name: "fs_supplier_current",
          period: { from: addDays(ctx.scope.today, -29), to: until },
          locationId: null,
          rows: rows.length + docs.length + unapproved,
          path: "/food-safety/suppliers",
        },
      ],
    };
  },
});

export const OPERATIONAL_TOOLS = [
  actionCentreTool,
  checklistsTodayTool,
  foodSafetyTodayTool,
  maintenanceOpenTool,
  certificatesExpiringTool,
  labourSummaryTool,
  approvalsWaitingTool,
  incidentsOpenTool,
  haccpPlanStatusTool,
  suppliersAttentionTool,
] as const;

/** The registry the Manager Copilot uses. */
export function copilotRegistry(): ToolRegistry {
  return createRegistry(OPERATIONAL_TOOLS as never);
}
