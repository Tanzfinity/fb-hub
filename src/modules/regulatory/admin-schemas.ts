import { z } from "zod";
import { DOC_TYPES, REG_AREAS, REG_CATEGORIES } from "./categories";
import { NATIONS } from "./jurisdiction";

/** Taventra Console input for the shared Library. The database (check_reg_admin, aal2) is the real check. */

const uuid = z.string().uuid();

/** A real calendar day as YYYY-MM-DD, or empty for none. */
const optionalDay = z
  .union([
    z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .refine((v) => {
        const d = new Date(`${v}T00:00:00Z`);
        return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
      }),
    z.literal(""),
  ])
  .optional()
  .transform((v) => (v ? v : null));

/**
 * Confirmed facts about an item, in the shape reg_admin_verify / reg_admin_item_facts take. Titles and
 * official text are never facts: anything else a form sends is dropped.
 */
export const factsSchema = z
  .object({
    docType: z.enum(DOC_TYPES),
    effectiveFrom: optionalDay,
    jurisdictions: z.array(z.enum(NATIONS)).max(NATIONS.length),
    categories: z.array(z.enum(REG_CATEGORIES)).max(REG_CATEGORIES.length),
    areas: z.array(z.enum(REG_AREAS)).max(REG_AREAS.length),
  })
  .transform((f) => ({
    doc_type: f.docType,
    effective_from: f.effectiveFrom,
    jurisdictions: f.jurisdictions,
    categories: f.categories,
    areas: f.areas,
  }));
export type Facts = z.output<typeof factsSchema>;

export const VERIFY_DECISIONS = ["verified", "rejected", "needs_more"] as const;

export const verifySchema = z.object({
  versionId: uuid,
  decision: z.enum(VERIFY_DECISIONS),
  notes: z
    .string()
    .max(4000)
    .optional()
    .transform((v) => (v && v.trim() ? v.trim() : null)),
});

export const candidateSchema = z.object({
  title: z.string().trim().min(1).max(500),
  officialUrl: z
    .string()
    .trim()
    .max(2000)
    .regex(/^https:\/\/[^\s]+$/),
  authority: z.string().trim().min(1).max(200),
  docType: z.enum(DOC_TYPES),
  category: z.enum(REG_CATEGORIES),
  nations: z.array(z.enum(NATIONS)).max(NATIONS.length),
  relevance: z.string().trim().min(1).max(2000),
  evidence: z.string().trim().min(1).max(4000),
});

export const candidateDecisionSchema = z.object({
  candidateId: uuid,
  decision: z.enum(["approved", "rejected"]),
  note: z
    .string()
    .max(2000)
    .optional()
    .transform((v) => (v && v.trim() ? v.trim() : null)),
});
