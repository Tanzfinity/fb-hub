import { z } from "zod";
import type { ModuleKey } from "@/core/modules";
import { readActionItems } from "./action-items";
import { defineTool, type AllowedSensitivity } from "./registry";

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
  events: ["event_numbers_due", "event_sheet_unissued", "event_task_mine"],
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
] as const;
