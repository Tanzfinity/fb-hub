/**
 * Food & Beverage service tools (prep list, 86 board, refusals log): the fixed value sets, the form
 * checks used by the server actions and small pure helpers. The database checks the same rules
 * again (supabase/migrations/20261213002200-002400). Pure.
 */
import { z } from "zod";
import { londonLocalToIso } from "@/core/time";

export const PREP_UNITS = [
  "each",
  "kg",
  "g",
  "litre",
  "ml",
  "bottle",
  "case",
  "pack",
  "box",
  "portion",
] as const;
export const PREP_PERIODS = ["all_day", "morning", "evening"] as const;
export const TASK_STATUSES = ["to_do", "doing", "done", "not_needed"] as const;
export const AREAS_86 = ["kitchen", "bar"] as const;
export const REASONS_86 = ["ran_out", "quality", "supplier", "equipment", "other"] as const;
export const REFUSAL_AREAS = ["bar", "restaurant", "other"] as const;
export const REFUSAL_PRODUCTS = ["alcohol", "other_age_restricted"] as const;
export const REFUSAL_REASONS = [
  "no_id",
  "id_not_accepted",
  "appeared_underage",
  "intoxicated",
  "proxy_purchase",
  "behaviour",
  "other",
] as const;
/** How long the description and notes of a refusal can be kept (the database takes 3 to 72 months). */
export const REFUSAL_TEXT_MONTHS = [3, 6, 12, 24, 36, 48, 72] as const;

export const ID_TYPES = ["passport", "driving_licence", "pass_card", "other"] as const;

export type TaskStatus = (typeof TASK_STATUSES)[number];
export type PrepPeriod = (typeof PREP_PERIODS)[number];

/** The database's short error codes, turned into message keys (under the fnb namespace). */
export const DB_CODES: Record<string, string> = {
  invalid_name: "errors.name",
  invalid_unit: "errors.invalid",
  invalid_department: "errors.department",
  link_unavailable: "errors.link",
  invalid_period: "errors.invalid",
  invalid_date: "errors.date",
  list_closed: "errors.listClosed",
  invalid_person: "errors.person",
  invalid_status: "errors.invalid",
  invalid_note: "errors.invalid",
  invalid_area: "errors.invalid",
  invalid_reason: "errors.invalid",
  already_86: "errors.already86",
  not_active: "errors.notActive",
  invalid_time: "errors.time",
  invalid_product: "errors.invalid",
  invalid_id_type: "errors.invalid",
  invalid_description: "errors.description",
  already_reviewed: "errors.alreadyReviewed",
};

export function prepProgress(tasks: { status: string }[]) {
  const done = tasks.filter((t) => t.status === "done").length;
  const open = tasks.filter((t) => t.status === "to_do" || t.status === "doing").length;
  const needed = done + open;
  return {
    total: tasks.length,
    done,
    open,
    percent: tasks.length === 0 ? 0 : needed === 0 ? 100 : Math.round((done / needed) * 100),
  };
}

type EightySixRow = { back_at: string | null; expires_at: string; marked_at: string };

/** Entries still on the board (not brought back, not past the 04:00 reset), newest first. */
export function activeEightySix<T extends EightySixRow>(rows: T[], now = new Date()): T[] {
  const at = now.getTime();
  return rows
    .filter((r) => r.back_at === null && new Date(r.expires_at).getTime() > at)
    .sort((a, b) => b.marked_at.localeCompare(a.marked_at));
}

// Form checks -------------------------------------------------------------------------------------

const blank = (v: unknown) =>
  v === "" || v === undefined || v === null || (typeof v === "string" && v.trim() === "")
    ? null
    : v;
const optionalUuid = z.preprocess(blank, z.uuid().nullable());
const optionalText = (max: number) => z.preprocess(blank, z.string().trim().max(max).nullable());
const name = z.string().trim().min(2).max(120);
const quantity = z.preprocess(blank, z.coerce.number().min(0).max(100000).nullable());

export const prepItemInput = z.object({
  itemId: optionalUuid.optional().default(null),
  locationId: z.uuid(),
  name,
  section: optionalText(40).optional().default(null),
  unit: z.enum(PREP_UNITS),
  par: quantity.optional().default(null),
  departmentId: optionalUuid.optional().default(null),
  recipeId: optionalUuid.optional().default(null),
  stockItemId: optionalUuid.optional().default(null),
  sort: z
    .preprocess(blank, z.coerce.number().int().min(0).max(10000).nullable())
    .optional()
    .transform((v) => v ?? 0),
});

export const buildListInput = z.object({
  locationId: z.uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  period: z.enum(PREP_PERIODS),
});

export const prepTaskInput = z
  .object({
    taskId: optionalUuid.optional().default(null),
    listId: optionalUuid.optional().default(null),
    name,
    quantity: quantity.optional().default(null),
    unit: z.enum(PREP_UNITS),
    assignedTo: optionalUuid.optional().default(null),
    departmentId: optionalUuid.optional().default(null),
  })
  .refine((v) => v.taskId !== null || v.listId !== null);

export const taskStatusInput = z.object({
  taskId: z.uuid(),
  status: z.enum(TASK_STATUSES),
  note: optionalText(300).optional().default(null),
});

export const eightySixInput = z.object({
  locationId: z.uuid(),
  name,
  area: z.enum(AREAS_86),
  reason: z.enum(REASONS_86),
  note: optionalText(200).optional().default(null),
  recipeId: optionalUuid.optional().default(null),
  stockItemId: optionalUuid.optional().default(null),
});

/** A refusal; occurredAt is a London datetime-local value, from 7 days ago to now (5 minutes' grace). */
export function refusalInput(now = new Date()) {
  return z.object({
    locationId: z.uuid(),
    occurredAt: z.string().transform((v, ctx) => {
      const iso = londonLocalToIso(v);
      const at = iso ? new Date(iso).getTime() : NaN;
      if (!iso || at > now.getTime() + 5 * 60_000 || at < now.getTime() - 7 * 24 * 60 * 60_000) {
        ctx.addIssue({ code: "custom", message: "time" });
        return z.NEVER;
      }
      return iso;
    }),
    area: z.enum(REFUSAL_AREAS),
    product: z.enum(REFUSAL_PRODUCTS),
    reason: z.enum(REFUSAL_REASONS),
    idType: z.preprocess(blank, z.enum(ID_TYPES).nullable()).optional().default(null),
    description: optionalText(200).optional().default(null),
    witnessId: optionalUuid.optional().default(null),
  });
}

export const refusalNoteInput = z.object({
  refusalId: z.uuid(),
  body: z.string().trim().min(1).max(500),
});

/** Name of a person by membership id (prep assignees and refusal witnesses store membership ids). */
export function memberName(
  team: { membershipId: string; name: string }[],
  membershipId: string | null | undefined,
): string {
  if (!membershipId) return "";
  return team.find((m) => m.membershipId === membershipId)?.name ?? "";
}
