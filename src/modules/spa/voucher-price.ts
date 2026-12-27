import { z } from "zod";
import { poundsToPence } from "@/core/money";

/** What was paid for a voucher. Only a business with Finance is asked; the database checks everything again. Pure. */
export const PAID_BY = ["card", "cash", "bank", "room", "other"] as const;

const paidSchema = z.object({
  paid: z.literal("paid"),
  price: z.string().max(12),
  paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  paidBy: z.enum(PAID_BY),
});
/** What stands in the form when it opens, for the database to compare. */
export type PriceNow = {
  paid_pence: number | null;
  paid_on: string | null;
  paid_by: string | null;
};
export const priceNow = (v: PriceNow) =>
  JSON.stringify({
    paid_pence: v.paid_pence ?? null,
    paid_on: v.paid_on ?? null,
    paid_by: v.paid_by ?? null,
  });
export const priceWasSchema = z
  .string()
  .max(200)
  .transform((v, ctx) => {
    try {
      return JSON.parse(v) as unknown;
    } catch {
      ctx.addIssue({ code: "custom" });
      return z.NEVER;
    }
  })
  .pipe(
    z.object({
      paid_pence: z.number().int().nullable(),
      paid_on: z.string().nullable(),
      paid_by: z.string().nullable(),
    }),
  );
type Price = { paid_pence?: number; paid_on?: string; paid_by?: (typeof PAID_BY)[number] };

/** Its part of the payload. Null: the person still has to say it. */
export function voucherPrice(form: Record<string, unknown>, hasFinance: boolean): Price | null {
  if (!hasFinance) return {};
  if (form.paid === "free") return { paid_pence: 0 };
  const read = paidSchema.safeParse(form);
  const pence = read.success ? poundsToPence(read.data.price) : null;
  if (!read.success || !pence) return null;
  return { paid_pence: pence, paid_on: read.data.paidOn, paid_by: read.data.paidBy };
}
