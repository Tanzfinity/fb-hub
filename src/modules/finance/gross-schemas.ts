import { z } from "zod";
import { STOCK_LINES, type StockLineKey } from "./gross-profit";
import { parsePounds } from "./money";
import { month, pounds } from "./schemas";

/** The forms of the gross profit. The database checks everything again. */
const text = (v: unknown) => (typeof v === "string" ? v : "");

export const stockValuesSchema = z
  .looseObject({ locationId: z.uuid("property"), month: month("month") })
  .transform((v, ctx) => {
    const changes: {
      at: "start" | "end";
      line: StockLineKey;
      pence: number | null;
      was: number | null;
    }[] = [];
    for (const line of STOCK_LINES)
      for (const at of ["start", "end"] as const) {
        const name = `${at}_${line}`;
        if (typeof v[name] !== "string") continue;
        const typed = parsePounds(text(v[name]));
        if (!typed.ok || (typed.pence !== null && typed.pence < 0)) {
          ctx.addIssue({ code: "custom", message: "stockValue" });
          return z.NEVER;
        }
        const was = parsePounds(text(v[`was_${name}`]));
        const before = was.ok ? was.pence : null;
        if (before === typed.pence) continue;
        changes.push({ at, line, pence: typed.pence, was: before });
      }
    return { locationId: v.locationId, month: v.month, changes };
  });

export const foodSplitSchema = z
  .object({
    locationId: z.uuid("property"),
    month: month("month"),
    /** Empty: take the split back. */
    food: pounds("foodSales", { min: 0 }),
    /** The food and drink sales that the person was shown. */
    total: pounds("foodSales", { min: 0 }),
  })
  .refine((v) => v.total !== null && (v.food === null || v.food <= v.total), "foodSales")
  .transform((v) => ({ ...v, total: v.total! }));
