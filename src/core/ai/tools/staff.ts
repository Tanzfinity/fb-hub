import { z } from "zod";
import type { Json } from "@/lib/supabase/database.types";
import {
  addDays,
  formatClock,
  formatDate,
  formatDateTime,
  formatTime,
  isoToLondonLocal,
  londonLocalToIso,
} from "@/core/time";
import { canUseLocation } from "./policy";
import { createRegistry, defineTool, unwrap, type ToolRegistry } from "./registry";

/**
 * Staff tools: read-only (Level 1), workspace level "staff" and up, and about the asking
 * person only. Each query is narrowed to the person in the database request AND filtered
 * again here, so a broader read (a manager's RLS, or a database slip) can never put another
 * person's row into a result.
 *
 * Permission keys (the minimum existing key each needs):
 *   - my_shifts          rota.view: "see the published rota at the properties they work at";
 *                        every team member's role template holds it.
 *   - my_tasks           assistant.ask: there is no task-view key (the app shows a person their
 *                        own tasks with the module alone); assistant.ask is the key that opens
 *                        the staff assistant at all.
 *   - my_requests        assistant.ask: a person's own leave and availability requests are shown
 *                        to them with the rota module alone; no other key fits.
 *   - procedures_for_me  assistant.ask: "ask questions answered from the business's published
 *                        SOPs", exactly this tool's purpose.
 *
 * Data minimisation: no notes are read (leave and availability notes can carry a reason the
 * person typed; shift notes are a manager's free text). Leave a manager recorded for the person
 * (absences, no-shows) is left out: it is an attendance record, not a request.
 *
 * Wired 10/12/2026: assistantRegistry() (./assistant-registry.ts) offers exactly these to a
 * staff-level person, and these plus the operational tools to managers; the database's tool
 * list (private.ai_core_tools, migration 20261210400000) names them. See docs/AI_CORE.md.
 */

const noInput = z.object({}).strict();

/** Fields a shift announces (mirrors src/modules/rota/announced.ts; parity test). */
const ANNOUNCED_FIELDS = [
  "membership_id",
  "department_id",
  "starts_at",
  "ends_at",
  "break_minutes",
  "role_label",
  "notes",
  "is_training",
] as const;

export type ShiftRow = {
  id: string;
  status?: string;
  location_id: string | null;
  membership_id: string | null;
  department_id?: string | null;
  starts_at: string;
  ends_at: string;
  break_minutes?: number;
  role_label?: string | null;
  is_training?: boolean;
  changed_since_publish?: boolean | null;
  published_version?: Json | null;
};

/**
 * What staff see of a published shift: the version they were last told about. Core may not
 * import from a module, so this is a copy of `asAnnounced()` (tested to give the same result).
 */
export function announcedShift<T extends ShiftRow>(s: T): T {
  const v = s.published_version;
  if (!s.changed_since_publish || !v || typeof v !== "object" || Array.isArray(v)) return s;
  const out = { ...s };
  for (const k of ANNOUNCED_FIELDS) {
    if (k in out && k in v) (out as Record<string, unknown>)[k] = (v as Record<string, unknown>)[k];
  }
  out.starts_at = new Date(out.starts_at).toISOString();
  out.ends_at = new Date(out.ends_at).toISOString();
  return out;
}

const SHIFT_DAYS = 14;

export const myShiftsTool = defineTool({
  name: "my_shifts",
  description:
    "This person's own published shifts for the next 14 days (today included), as they were last announced: date, start and end time, property, role and whether it is training. Never anyone else's shifts.",
  input: noInput,
  modules: ["rota"],
  permission: "rota.view",
  sensitivity: "personal",
  access: "read",
  maxLevel: 1,
  minLevel: "staff",
  departmentScoped: false,
  async run(ctx) {
    const { scope } = ctx;
    const me = scope.membershipId;
    const until = addDays(scope.today, SHIFT_DAYS);
    // Wider than the window: a published change can move a shift; the announced time decides.
    const rows = unwrap(
      await ctx.db
        .from("shifts")
        .select(
          "id, status, location_id, membership_id, department_id, starts_at, ends_at, break_minutes, role_label, is_training, changed_since_publish, published_version",
        )
        .eq("organisation_id", scope.organisationId)
        .or(`membership_id.eq.${me},published_version->>membership_id.eq.${me}`)
        .eq("status", "published")
        .gte("ends_at", londonLocalToIso(`${addDays(scope.today, -1)}T00:00`)!)
        .lt("starts_at", londonLocalToIso(`${addDays(scope.today, 2 * SHIFT_DAYS)}T00:00`)!)
        .order("starts_at")
        .order("id")
        .limit(200),
    ) as ShiftRow[];
    const shifts = rows
      .filter((s) => s.status === "published")
      .map(announcedShift)
      .filter((s) => s.membership_id === me)
      .filter((s) => {
        const day = isoToLondonLocal(s.starts_at).slice(0, 10);
        return day >= scope.today && day < until;
      })
      .filter((s) => !s.location_id || canUseLocation(scope, s.location_id))
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at) || a.id.localeCompare(b.id));
    const locationIds = [...new Set(shifts.map((s) => s.location_id).filter(Boolean))] as string[];
    const places = locationIds.length
      ? (unwrap(await ctx.db.from("locations").select("id, name").in("id", locationIds)) as {
          id: string;
          name: string;
        }[])
      : [];
    const placeName = new Map(places.map((p) => [p.id, p.name]));
    return {
      data: {
        days: SHIFT_DAYS,
        shift_count: shifts.length,
        shifts: shifts.slice(0, 20).map((s) => ({
          starts: formatDateTime(s.starts_at),
          ends: formatClock(s.ends_at),
          property: s.location_id ? (placeName.get(s.location_id) ?? null) : null,
          role: s.role_label ?? null,
          training: Boolean(s.is_training),
        })),
      },
      sources: [
        {
          kind: "table",
          name: "shifts",
          period: { from: scope.today, to: addDays(until, -1) },
          locationId: null,
          rows: shifts.length,
          path: "/rota/me",
        },
      ],
    };
  },
});

const PRIORITY_ORDER: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3 };

type TaskRow = {
  id: string;
  title: string;
  priority: string;
  due_at: string | null;
  status: string;
  assignee_id: string | null;
  assigned_role_id: string | null;
  location_id: string | null;
};

/** A task is the person's: assigned to them, or to their role with nobody named. */
export function isOwnTask(
  scope: { userId: string; roleId: string | null },
  t: Pick<TaskRow, "assignee_id" | "assigned_role_id">,
): boolean {
  if (t.assignee_id) return t.assignee_id === scope.userId;
  return scope.roleId !== null && t.assigned_role_id === scope.roleId;
}

export const myTasksTool = defineTool({
  name: "my_tasks",
  description:
    "This person's own open tasks (assigned to them, or to their role with nobody named), with priority and due time. Never other people's tasks.",
  input: noInput,
  modules: ["tasks"],
  permission: "assistant.ask",
  sensitivity: "personal",
  access: "read",
  maxLevel: 1,
  minLevel: "staff",
  departmentScoped: false,
  async run(ctx) {
    const { scope } = ctx;
    const mine = scope.roleId
      ? `assignee_id.eq.${scope.userId},and(assignee_id.is.null,assigned_role_id.eq.${scope.roleId})`
      : `assignee_id.eq.${scope.userId}`;
    const rows = unwrap(
      await ctx.db
        .from("tasks")
        .select("id, title, priority, due_at, status, assignee_id, assigned_role_id, location_id")
        .eq("organisation_id", scope.organisationId)
        .eq("status", "open")
        .or(mine)
        .order("due_at")
        .order("id")
        .limit(200),
    ) as TaskRow[];
    const now = londonLocalToIso(`${scope.today}T00:00`)!;
    const tasks = rows
      .filter((t) => t.status === "open" && isOwnTask(scope, t))
      // The property boundary always applies; a named property narrows it further.
      .filter(
        (t) =>
          !t.location_id ||
          (canUseLocation(scope, t.location_id) &&
            (!scope.locationId || t.location_id === scope.locationId)),
      )
      .sort(
        (a, b) =>
          (PRIORITY_ORDER[a.priority] ?? 9) - (PRIORITY_ORDER[b.priority] ?? 9) ||
          (a.due_at ?? "9999").localeCompare(b.due_at ?? "9999") ||
          a.id.localeCompare(b.id),
      );
    const overdue = tasks.filter((t) => t.due_at && t.due_at < now);
    return {
      data: {
        open_tasks: tasks.length,
        overdue_tasks: overdue.length,
        tasks: tasks.slice(0, 10).map((t) => ({
          title: t.title,
          priority: t.priority,
          due: t.due_at ? formatDateTime(t.due_at) : null,
          overdue: Boolean(t.due_at && t.due_at < now),
        })),
      },
      sources: [
        {
          kind: "table",
          name: "tasks",
          period: null,
          locationId: scope.locationId,
          rows: tasks.length,
          path: "/tasks",
        },
      ],
    };
  },
});

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

type LeaveRow = {
  id: string;
  membership_id: string;
  kind: string;
  starts_on: string;
  ends_on: string;
  status: string;
  recorded_by: string | null;
};

type AvailabilityRow = {
  id: string;
  membership_id: string;
  weekday: number;
  start_time: string | null;
  end_time: string | null;
  status: string | null;
  starts_on: string | null;
  ends_on: string | null;
};

export const myRequestsTool = defineTool({
  name: "my_requests",
  description:
    "This person's own leave requests (from 30 days ago on) and availability, with their status as stored (for example pending, approved or declined). No notes or reasons. Never anyone else's requests.",
  input: noInput,
  modules: ["rota"],
  permission: "assistant.ask",
  sensitivity: "personal",
  access: "read",
  maxLevel: 1,
  minLevel: "staff",
  departmentScoped: false,
  async run(ctx) {
    const { scope } = ctx;
    const me = scope.membershipId;
    const [leaveRes, availabilityRes] = await Promise.all([
      ctx.db
        .from("leave_requests")
        .select("id, membership_id, kind, starts_on, ends_on, status, recorded_by")
        .eq("organisation_id", scope.organisationId)
        .eq("membership_id", me)
        .is("recorded_by", null)
        .gte("ends_on", addDays(scope.today, -30))
        .order("starts_on")
        .order("id")
        .limit(100),
      ctx.db
        .from("availability")
        .select("id, membership_id, weekday, start_time, end_time, status, starts_on, ends_on")
        .eq("organisation_id", scope.organisationId)
        .eq("membership_id", me)
        .or(`ends_on.is.null,ends_on.gte.${scope.today}`)
        .order("weekday")
        .order("id")
        .limit(100),
    ]);
    const leave = (unwrap(leaveRes) as LeaveRow[]).filter(
      (r) => r.membership_id === me && !r.recorded_by,
    );
    const availability = (unwrap(availabilityRes) as AvailabilityRow[]).filter(
      (r) => r.membership_id === me,
    );
    // Statuses are passed on as stored text, so new ones read correctly without a code change.
    const pending = [...leave, ...availability].filter((r) => r.status === "pending").length;
    return {
      data: {
        leave_requests: leave.slice(0, 20).map((r) => ({
          kind: r.kind,
          from: formatDate(r.starts_on),
          to: formatDate(r.ends_on),
          status: String(r.status ?? ""),
        })),
        availability: availability.slice(0, 20).map((r) => ({
          weekday: WEEKDAYS[r.weekday - 1] ?? null,
          from_time: r.start_time ? formatTime(r.start_time) : null,
          to_time: r.end_time ? formatTime(r.end_time) : null,
          from_date: r.starts_on ? formatDate(r.starts_on) : null,
          to_date: r.ends_on ? formatDate(r.ends_on) : null,
          status: String(r.status ?? ""),
        })),
        pending_requests: pending,
      },
      sources: [
        {
          kind: "table",
          name: "leave_requests",
          period: { from: addDays(scope.today, -30), to: scope.today },
          locationId: null,
          rows: leave.length,
          path: "/rota/me",
        },
        {
          kind: "table",
          name: "availability",
          period: null,
          locationId: null,
          rows: availability.length,
          path: "/rota/me",
        },
      ],
    };
  },
});

type SopVersionRow = {
  id: string;
  document_id: string;
  status: string;
  version_no: number;
  published_at: string | null;
  target_role_ids: string[] | null;
  target_location_ids: string[] | null;
};

type SopDocumentRow = {
  id: string;
  title: string;
  current_version_id: string | null;
  archived_at: string | null;
};

export const proceduresForMeTool = defineTool({
  name: "procedures_for_me",
  description:
    "Published procedures (SOPs) this person may read and that are aimed at them: for every role or their role, and for every property or theirs. Titles and publication dates only. Optional search on the title.",
  input: z
    .object({
      search: z
        .string()
        .trim()
        .min(2)
        .max(80)
        .optional()
        .describe("Words to look for in the procedure title."),
    })
    .strict(),
  modules: ["sop_library"],
  permission: "assistant.ask",
  sensitivity: "operational",
  access: "read",
  maxLevel: 1,
  minLevel: "staff",
  departmentScoped: false,
  async run(ctx, input) {
    const { scope } = ctx;
    const [versionsRes, docsRes] = await Promise.all([
      ctx.db
        .from("sop_versions")
        .select(
          "id, document_id, status, version_no, published_at, target_role_ids, target_location_ids",
        )
        .eq("organisation_id", scope.organisationId)
        .eq("status", "published")
        .order("document_id")
        .order("id")
        .limit(1000),
      ctx.db
        .from("sop_documents")
        .select("id, title, current_version_id, archived_at")
        .eq("organisation_id", scope.organisationId)
        .is("archived_at", null)
        .order("title")
        .order("id")
        .limit(1000),
    ]);
    const versions = unwrap(versionsRes) as SopVersionRow[];
    const docs = unwrap(docsRes) as SopDocumentRow[];
    const places = scope.locationId ? [scope.locationId] : [...scope.assignedLocationIds];
    const forMe = (v: SopVersionRow) => {
      const roles = v.target_role_ids ?? [];
      const locs = v.target_location_ids ?? [];
      const roleOk = roles.length === 0 || (scope.roleId !== null && roles.includes(scope.roleId));
      const locOk =
        locs.length === 0 ||
        (scope.permissions.has("locations.access_all") && !scope.locationId) ||
        locs.some((l) => places.includes(l));
      return roleOk && locOk;
    };
    // Re-checked in code, not only in the query: published versions of live documents only.
    const byId = new Map(versions.filter((v) => v.status === "published").map((v) => [v.id, v]));
    const needle = input.search?.toLowerCase() ?? null;
    const procedures = docs.flatMap((d) => {
      if (d.archived_at) return [];
      const v = d.current_version_id ? byId.get(d.current_version_id) : undefined;
      if (!v || !forMe(v)) return [];
      if (needle && !d.title.toLowerCase().includes(needle)) return [];
      return [{ d, v }];
    });
    return {
      data: {
        procedures_found: procedures.length,
        procedures: procedures.slice(0, 15).map(({ d, v }) => ({
          title: d.title,
          version: v.version_no,
          published: v.published_at ? formatDate(v.published_at) : null,
        })),
      },
      sources: [
        {
          kind: "table",
          name: "sop_documents",
          period: null,
          locationId: scope.locationId,
          rows: procedures.length,
          path: "/sops",
        },
      ],
    };
  },
});

export const STAFF_TOOLS = [
  myShiftsTool,
  myTasksTool,
  myRequestsTool,
  proceduresForMeTool,
] as const;

/** The staff tool pack on its own (the assistant uses assistantRegistry()). */
export function staffRegistry(): ToolRegistry {
  return createRegistry(STAFF_TOOLS as never);
}
