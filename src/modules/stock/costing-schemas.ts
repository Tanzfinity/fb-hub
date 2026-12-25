import { z } from "zod";
import { poundsToPence } from "@/core/money";
import { STOCK_UNITS } from "./constants";
import { VAT_RATES, type VatRate } from "./costing";

export const MAX_COSTING_LINES = 60;

const quantity = z.coerce
  .number()
  .gt(0)
  .max(100000)
  // At most 3 decimal places; a small tolerance because 1.005 * 1000 is not exactly 1005.
  .refine((q) => Math.abs(Math.round(q * 1000) - q * 1000) < 1e-6);
const note = z
  .string()
  .trim()
  .max(60)
  .optional()
  .transform((n) => (n ? n : null));

const itemLine = z
  .object({ itemId: z.uuid(), quantity, unit: z.enum(STOCK_UNITS), note })
  .transform((l) => ({ item_id: l.itemId, quantity: l.quantity, unit: l.unit, note: l.note }));
const subLine = z
  .object({ subRecipeId: z.uuid(), quantity, unit: z.literal("portion"), note })
  .transform((l) => ({
    sub_recipe_id: l.subRecipeId,
    quantity: l.quantity,
    unit: l.unit,
    note: l.note,
  }));

function parseJson(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

/** A dish or sub-recipe's costing; `lines` arrives as a JSON string from the form. */
export const costingSchema = z.object({
  recipeId: z.uuid(),
  yieldPortions: z.coerce.number().int().min(1).max(1000),
  targetGp: z.coerce
    .number()
    .min(1)
    .max(95)
    .refine((n) => Math.round(n * 10) === n * 10),
  lines: z.preprocess(parseJson, z.array(z.union([itemLine, subLine])).max(MAX_COSTING_LINES)),
});

/** A selling price at a site, including VAT; an empty price removes it. */
export const priceSchema = z
  .object({
    recipeId: z.uuid(),
    locationId: z.uuid(),
    price: z
      .string()
      .trim()
      .transform((p, ctx) => {
        if (p === "") return null;
        const pence = poundsToPence(p);
        if (pence === null || pence > 100_000_000) {
          ctx.addIssue({ code: "custom", message: "price" });
          return z.NEVER;
        }
        return pence;
      }),
    vatRate: z.coerce
      .number()
      .int()
      .refine((v): v is VatRate => (VAT_RATES as readonly number[]).includes(v)),
  })
  .transform(({ price, ...rest }) => ({ ...rest, pricePence: price }));

export type CostingInput = z.output<typeof costingSchema>;
export type PriceInput = z.output<typeof priceSchema>;

/** Which box to correct (stock.costing.errors). */
export function costingProblem(
  error: z.ZodError,
): "quantity" | "yield" | "target" | "price" | "invalid" {
  const wrong = new Set(error.issues.map((i) => i.path[0]));
  if (wrong.has("price")) return "price";
  if (wrong.has("yieldPortions")) return "yield";
  if (wrong.has("targetGp")) return "target";
  return wrong.has("lines") ? "quantity" : "invalid";
}
