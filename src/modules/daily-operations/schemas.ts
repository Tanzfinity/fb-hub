import { z } from "zod";

export const CHECKLIST_CATEGORIES = [
  "opening",
  "closing",
  "cleaning",
  "food_safety",
  "safety",
  "other",
] as const;
export const CHECK_KINDS = ["check", "text", "number", "temperature", "photo"] as const;
export const FREQUENCIES = ["daily", "weekly", "on_demand"] as const;

const optionalNumber = z
  .union([z.string(), z.number(), z.null()])
  .optional()
  .transform((v) => (v === "" || v === null || v === undefined ? null : Number(v)))
  .refine((v) => v === null || Number.isFinite(v), "number");

export const checklistItemSchema = z
  .object({
    kind: z.enum(CHECK_KINDS),
    label: z.string().trim().min(1, "label").max(200, "label"),
    required: z.boolean().default(true),
    min: optionalNumber,
    max: optionalNumber,
    unit: z.string().trim().max(10).optional().default(""),
    guidance: z.string().trim().max(500).optional().default(""),
  })
  .refine((i) => i.min === null || i.max === null || i.min <= i.max, "range")
  .transform((i) =>
    i.kind === "number" || i.kind === "temperature"
      ? { ...i, unit: i.kind === "temperature" && !i.unit ? "°C" : i.unit }
      : { ...i, min: null, max: null, unit: "" },
  );

export const checklistTemplateSchema = z.object({
  templateId: z.uuid().nullable(),
  // Missing on a page opened before this check: the database says it is out of date.
  seen: z.iso.datetime({ offset: true }).nullable().default(null),
  locationId: z.uuid().nullable(),
  // Optional, so a page opened before an update can still save.
  departmentId: z.uuid().nullable().default(null),
  name: z.string().trim().min(2, "name").max(120, "name"),
  description: z.string().trim().max(500).default(""),
  category: z.enum(CHECKLIST_CATEGORIES),
  frequency: z.enum(FREQUENCIES),
  weekdays: z.array(z.number().int().min(1).max(7)).min(1, "weekdays").max(7),
  dueTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .nullable(),
  items: z.array(checklistItemSchema).min(1, "items").max(100, "items"),
});

export type ChecklistItemInput = z.input<typeof checklistItemSchema>;

export const responseSchema = z
  .object({
    orgSlug: z.string().min(3).max(48),
    runId: z.uuid(),
    itemId: z.uuid(),
    clientId: z.uuid(),
    valueBool: z.boolean().nullable().optional(),
    valueText: z.string().max(1000).nullable().optional(),
    valueNumber: z.number().finite().nullable().optional(),
    photoPath: z.string().max(300).nullable().optional(),
    comment: z.string().max(500).nullable().optional(),
    respondedAt: z.iso.datetime(),
  })
  .refine(
    (r) =>
      r.valueBool !== undefined ||
      r.valueText !== undefined ||
      r.valueNumber !== undefined ||
      r.photoPath !== undefined,
    "empty",
  );

export type ResponseInput = z.infer<typeof responseSchema>;
