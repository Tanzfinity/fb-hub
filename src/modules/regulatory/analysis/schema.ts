import { z } from "zod";

/**
 * The fixed form of a regulatory explanation (spec §8), stored in reg_analyses.fields for methods
 * ai_practice and ai_live. Every claim quotes the document and names the anchors it comes from; the
 * citation check (./check.ts) drops any claim whose quote is not found there. Pure.
 */

function realDate(s: string): boolean {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export const claimSchema = z.object({
  text: z.string().trim().min(1).max(400),
  anchors: z.array(z.string().min(1).max(120)).min(1).max(4),
  quote: z.string().trim().min(8).max(400),
});

export const DATE_KINDS = ["in_force", "deadline", "consultation_closes", "other"] as const;

export const dateClaimSchema = claimSchema.extend({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine(realDate, "Not a real date"),
  kind: z.enum(DATE_KINDS),
});

export const analysisFieldsSchema = z.object({
  points: z.array(claimSchema).max(8),
  duties: z.array(claimSchema).max(12),
  dates: z.array(dateClaimSchema).max(8),
  still_to_verify: z.array(z.string().trim().min(1).max(300)).max(10),
});

export type Claim = z.infer<typeof claimSchema>;
export type DateClaim = z.infer<typeof dateClaimSchema>;
export type AnalysisFields = z.infer<typeof analysisFieldsSchema>;

/** A section of the document as the analysis sees it. */
export type AnalysisSection = { anchor: string; heading?: string | null; body: string };

/** The comparison reg_record_version stores on a version. */
export type VersionChanges = { added?: string[]; changed?: string[]; removed?: string[] } | null;
