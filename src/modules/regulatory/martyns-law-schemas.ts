import { z } from "zod";
import { DRILL_MONTHS } from "./martyns-law";

export const SIA_REASONS = [
  "became_responsible",
  "details_changed",
  "no_longer_responsible",
] as const;

export const siteSchema = z.object({
  locationId: z.uuid(),
  capacity: z.coerce.number().int().min(1).max(100000),
  note: z.string().trim().max(200).default(""),
  drillMonths: z.coerce
    .number()
    .int()
    .refine((m) => (DRILL_MONTHS as readonly number[]).includes(m)),
});

export const packSchema = z.object({ locationId: z.uuid() });

/** `today` is the business's date (Europe/London), ISO YYYY-MM-DD. */
export function noticeSchema(today: string) {
  return z.object({
    locationId: z.uuid(),
    notifiedOn: z.iso.date().refine((d) => d >= "2025-04-03" && d <= today),
    reason: z.enum(SIA_REASONS),
    note: z.string().trim().max(300).default(""),
  });
}
