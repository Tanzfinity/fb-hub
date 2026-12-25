import { z } from "zod";
import type { ModuleKey } from "@/core/modules";
import { addDays, formatDate } from "@/core/time";
import { readActionItems } from "./action-items";
import { defineTool, unwrap, type AllowedSensitivity, type ToolContext } from "./registry";

/**
 * "Needs attention" tools, one per module (AI readiness sweep, design
 * docs/superpowers/specs/2026-12-10-ai-readiness-sweep-design.md §5.1). Each reads the person's
 * Action Centre and keeps its module's kinds, so the AI sees exactly what the Action Centre
 * shows and the two cannot disagree. The Action Centre has applied each kind's module,
 * permission and property rules; the tool adds its module check (policy.ts), the property
 * filter and the masking of items about people. Read-only, Level 1, department level and up.
 */

const attentionInput = z
  .object({
    locationId: z
      .uuid()
      .optional()
      .describe("A property id; leave out for every property the person can see."),
  })
  .strict();

type AttentionSpec = {
  name: string;
  module: ModuleKey;
  kinds: readonly string[];
  description: string;
  /** personal where titles are free text that can name a person. */
  sensitivity: AllowedSensitivity;
};

export function attentionTool(spec: AttentionSpec) {
  const kinds: ReadonlySet<string> = new Set(spec.kinds);
  return defineTool({
    name: spec.name,
    description: `${spec.description} Severity 1 is urgent. Snoozed items are left out. Items about people are shown by kind only (title null, masked true).`,
    input: attentionInput,
    modules: [spec.module],
    permission: "assistant.copilot",
    sensitivity: spec.sensitivity,
    access: "read",
    maxLevel: 1,
    minLevel: "department",
    departmentScoped: false,
    async run(ctx, input) {
      return readActionItems(ctx, input.locationId ?? null, kinds);
    },
  });
}

/** The module kinds each tool reads (names as in private.action_items_for). */
export const ATTENTION_KINDS = {
  allergens: ["allergen_review", "allergen_unapproved", "allergen_unread"],
  audits: ["audit_approval", "audit_action_overdue", "audit_action_mine", "audit_due"],
  briefings: ["briefing_unread"],
  events: [
    "event_numbers_due",
    "event_hold_due",
    "event_enquiry_waiting",
    "event_invoice_overdue",
    "event_sheet_unissued",
    "event_task_mine",
  ],
  handovers: ["handover_unacknowledged"],
  stock: ["stock_low", "stocktake_approval", "stocktake_open"],
  sop_library: ["sop_acknowledgement", "sop_review"],
  time_attendance: ["clock_in_missing", "timesheets_to_approve"],
} as const satisfies Partial<Record<ModuleKey, readonly string[]>>;

export const allergensAttentionTool = attentionTool({
  name: "allergens_attention",
  module: "allergens",
  kinds: ATTENTION_KINDS.allergens,
  description:
    "Allergen items that need attention: dishes waiting for review or approval, and approved changes not yet read.",
  sensitivity: "operational",
});

export const auditsAttentionTool = attentionTool({
  name: "audits_attention",
  module: "audits",
  kinds: ATTENTION_KINDS.audits,
  description:
    "Audits that need attention: audits due, audits waiting for approval, and overdue audit actions.",
  sensitivity: "personal",
});

export const briefingsAttentionTool = attentionTool({
  name: "briefings_attention",
  module: "briefings",
  kinds: ATTENTION_KINDS.briefings,
  description: "Published briefings this person has not read yet.",
  sensitivity: "personal",
});

export const eventsAttentionTool = attentionTool({
  name: "events_attention",
  module: "events",
  kinds: ATTENTION_KINDS.events,
  description:
    "Functions and events that need attention: final numbers due, function sheets not issued, and event tasks.",
  sensitivity: "personal",
});

export const handoversAttentionTool = attentionTool({
  name: "handovers_attention",
  module: "handovers",
  kinds: ATTENTION_KINDS.handovers,
  description: "Shift handovers waiting to be acknowledged.",
  sensitivity: "personal",
});

export const stockAttentionTool = attentionTool({
  name: "stock_attention",
  module: "stock",
  kinds: ATTENTION_KINDS.stock,
  description:
    "Stock that needs attention: items at or below their reorder level, and stocktakes open or waiting for approval.",
  sensitivity: "operational",
});

export const sopsAttentionTool = attentionTool({
  name: "sops_attention",
  module: "sop_library",
  kinds: ATTENTION_KINDS.sop_library,
  description: "SOPs waiting for review, and published SOPs this person has not acknowledged.",
  sensitivity: "operational",
});

export const timeAttentionTool = attentionTool({
  name: "time_attention",
  module: "time_attendance",
  kinds: ATTENTION_KINDS.time_attendance,
  description:
    "Time and attendance items: missed clock-ins and timesheets to approve, by kind and count only (never names).",
  sensitivity: "operational",
});

/** The properties the person can reach (or just the one asked for), by name. */
async function reachableProperties(ctx: ToolContext, locationId: string | undefined) {
  const allLocations = ctx.scope.permissions.has("locations.access_all");
  return (
    unwrap(
      await ctx.db
        .from("locations")
        .select("id, name")
        .eq("organisation_id", ctx.scope.organisationId)
        .order("name")
        .order("id")
        .limit(50),
    ) as { id: string; name: string }[]
  )
    .filter((l) => allLocations || ctx.scope.assignedLocationIds.has(l.id))
    .filter((l) => !locationId || l.id === locationId)
    .sort((a, b) => a.name.localeCompare(b.name, "en-GB") || a.id.localeCompare(b.id));
}

type BoardRow = {
  number: string;
  cleanliness: "dirty" | "in_progress" | "clean" | "inspected";
  occupancy: string;
  service: string;
  priority: number;
};

export const housekeepingRoomsTool = defineTool({
  name: "housekeeping_rooms",
  description:
    "Rooms at each property right now: how many are dirty, being cleaned, clean and inspected, how many have a guest in (occupied or due out), how many are out of order or out of service, and the room numbers marked priority (highest first, up to 10). Never says who a room is assigned to.",
  input: attentionInput,
  modules: ["housekeeping"],
  permission: "housekeeping.view",
  sensitivity: "operational",
  access: "read",
  maxLevel: 1,
  minLevel: "department",
  departmentScoped: false,
  async run(ctx, input) {
    const properties = await reachableProperties(ctx, input.locationId);
    const boards = await Promise.all(
      properties.map(async (l) =>
        // Only the columns used here are kept; assigned_to and note never leave this function.
        (
          unwrap(
            await ctx.db.rpc("hk_board", {
              p_org: ctx.scope.organisationId,
              p_location_id: l.id,
            }),
          ) as unknown as BoardRow[]
        ).map(({ number, cleanliness, occupancy, service, priority }) => ({
          number,
          cleanliness,
          occupancy,
          service,
          priority,
        })),
      ),
    );
    return {
      data: {
        properties: properties.map((l, i) => {
          const rooms = boards[i];
          const by_cleanliness = { dirty: 0, in_progress: 0, clean: 0, inspected: 0 };
          for (const r of rooms) by_cleanliness[r.cleanliness] += 1;
          return {
            property: l.name,
            rooms: rooms.length,
            by_cleanliness,
            occupied: rooms.filter((r) => r.occupancy === "occupied" || r.occupancy === "due_out")
              .length,
            out_of_order: rooms.filter((r) => r.service !== "in_service").length,
            priority_rooms: rooms
              .filter((r) => r.priority > 0)
              .sort(
                (a, b) =>
                  b.priority - a.priority ||
                  a.number.localeCompare(b.number, "en-GB", { numeric: true }),
              )
              .slice(0, 10)
              .map((r) => r.number),
          };
        }),
      },
      sources: [
        {
          kind: "function",
          name: "hk_board",
          period: { from: ctx.scope.today, to: ctx.scope.today },
          locationId: input.locationId ?? null,
          rows: boards.reduce((n, b) => n + b.length, 0),
          path: "/housekeeping",
        },
      ],
    };
  },
});

type FigureRow = {
  location_id: string;
  day: string;
  arrivals_rooms: number;
  departures_rooms: number;
  inhouse_rooms: number;
  inhouse_guests: number;
  occupancy_pct: number | null;
  synced_at: string;
};

const STALE_MS = 24 * 3_600_000;

export const hotelFiguresTool = defineTool({
  name: "hotel_figures",
  description:
    "Today's and tomorrow's room figures from the property management system for each property: arrivals, departures and in-house rooms, in-house guests and occupancy. Counts only, no guest details. stale is true when the figures were last synced more than 24 hours ago; synced is false when there are no figures for that day.",
  input: attentionInput,
  modules: ["pms"],
  permission: "pms.view",
  sensitivity: "operational",
  access: "read",
  maxLevel: 1,
  minLevel: "department",
  departmentScoped: false,
  async run(ctx, input) {
    const properties = await reachableProperties(ctx, input.locationId);
    const days = [ctx.scope.today, addDays(ctx.scope.today, 1)];
    const ids = properties.map((l) => l.id);
    const rows = ids.length
      ? (unwrap(
          await ctx.db
            .from("pms_daily_figures")
            .select(
              "location_id, day, arrivals_rooms, departures_rooms, inhouse_rooms, inhouse_guests, occupancy_pct, synced_at",
            )
            .eq("organisation_id", ctx.scope.organisationId)
            .in("location_id", ids)
            .in("day", days),
        ) as FigureRow[])
      : [];
    const now = Date.now();
    return {
      data: {
        properties: properties.flatMap((l) =>
          days.map((day) => {
            const r = rows.find((x) => x.location_id === l.id && x.day === day);
            return {
              property: l.name,
              day: formatDate(day),
              arrivals_rooms: r?.arrivals_rooms ?? null,
              departures_rooms: r?.departures_rooms ?? null,
              inhouse_rooms: r?.inhouse_rooms ?? null,
              inhouse_guests: r?.inhouse_guests ?? null,
              occupancy_pct: r?.occupancy_pct ?? null,
              synced: Boolean(r),
              stale: r ? now - Date.parse(r.synced_at) > STALE_MS : false,
            };
          }),
        ),
      },
      sources: [
        {
          kind: "table",
          name: "pms_daily_figures",
          period: { from: days[0], to: days[1] },
          locationId: input.locationId ?? null,
          rows: rows.length,
          path: "/today",
        },
      ],
    };
  },
});

/** Every readiness tool; joins the Copilot's registry with its database entry (Task 3). */
export const READINESS_TOOLS = [
  allergensAttentionTool,
  auditsAttentionTool,
  briefingsAttentionTool,
  eventsAttentionTool,
  handoversAttentionTool,
  stockAttentionTool,
  sopsAttentionTool,
  timeAttentionTool,
  housekeepingRoomsTool,
  hotelFiguresTool,
] as const;
