import { z } from "zod";
import { REG_CATEGORIES } from "./categories";
import { NATIONS } from "./jurisdiction";

const uuid = z.string().uuid();
const optionalUuid = z
  .union([uuid, z.literal(""), z.null()])
  .optional()
  .transform((v) => (v ? v : null));
const optionalText = (max: number) =>
  z
    .string()
    .max(max)
    .optional()
    .transform((v) => (v && v.trim() ? v.trim() : null));
const optionalDate = z
  .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal("")])
  .optional()
  .transform((v) => (v ? v : null));

/** What the business decides about an item (impact_assessment_required is worked out, never chosen). */
export const BUSINESS_DECISIONS = ["action_required", "implemented", "not_applicable"] as const;
export const REVIEW_FREQUENCIES = [
  "none",
  "monthly",
  "quarterly",
  "six_monthly",
  "annual",
] as const;
export const OBLIGATION_STATUSES = ["action_required", "implemented", "retired"] as const;
export const CONTROL_KINDS = [
  "checklist_template",
  "audit_template",
  "sop",
  "haccp_plan",
  "mt_asset",
  "certificate_type",
  "refusals_log",
] as const;
export type ControlKind = (typeof CONTROL_KINDS)[number];

export const assessSchema = z.object({
  itemId: uuid,
  locationId: optionalUuid,
  status: z.enum(BUSINESS_DECISIONS),
  areas: z.array(z.string().max(40)).max(20).default([]),
  departmentKinds: z.array(z.string().max(40)).max(20).default([]),
  notes: optionalText(4000),
});

export const obligationSchema = z.object({
  id: optionalUuid,
  itemId: uuid,
  requirement: z.string().trim().min(3).max(2000),
  jurisdictions: z.array(z.enum(NATIONS)).max(4).default([]),
  responsibleRole: optionalText(120),
  effectiveFrom: optionalDate,
  evidenceExpected: optionalText(1000),
  reviewFrequency: z.enum(REVIEW_FREQUENCIES),
  status: z.enum(OBLIGATION_STATUSES).default("action_required"),
  reviewDue: optionalDate,
});

export const controlLinkSchema = z.object({
  obligationId: uuid,
  kind: z.enum(CONTROL_KINDS),
  refId: uuid,
  on: z.boolean(),
});

export const prefsSchema = z.object({
  categories: z.array(z.enum(REG_CATEGORIES)).max(REG_CATEGORIES.length),
  digest: z.boolean(),
  effectiveReminders: z.boolean().default(true),
});
