import { z } from "zod";
import { parsePounds } from "./money";
import { needsPayback, PURCHASE_KINDS, REPAIR_QUESTIONS, type RepairAnswers } from "./purchases";
import { blank, day, month, optional, place, pounds, tick } from "./schemas";
import { AREAS } from "./statement";

/** The forms of big purchases and of what the business owns. A failure is the name of a message under `finance.errors`. */

const id = z.uuid();
const text = (message: string, min: number, max: number) =>
  z.preprocess(blank, z.string(message).min(min, message).max(max, message));
const long = (message: string, max: number) =>
  optional(z.string().min(2, message).max(max, message));
const above = (message: string) => pounds(message, { min: 1 }).refine((v) => v !== null, message);
const orZero = (message: string) => pounds(message, { min: 0 }).transform((v) => v ?? 0);
const seen = z.coerce.number().int().min(1);
/** Years, also "2.5": the database keeps months. */
const life = z.preprocess(
  blank,
  z.coerce
    .number("life")
    .min(1 / 12, "life")
    .max(50, "life")
    .transform((v) => Math.max(1, Math.round(v * 12))),
);

const quotes = z
  .string()
  .optional()
  .transform((v, ctx) => {
    const read = z
      .array(
        z.object({
          supplier: z.string().trim().max(120),
          amount: z.string().max(20),
          note: z.string().trim().max(300).default(""),
          chosen: z.boolean().default(false),
        }),
      )
      .max(10)
      .safeParse(jsonOf(v || "[]"));
    const list = read.data
      ?.filter((q) => q.supplier || q.amount.trim() || q.note)
      .map((q) => ({ ...q, pence: parsePounds(q.amount) }));
    if (!list || list.some((q) => q.supplier.length < 2 || !q.pence.ok || !q.pence.pence)) {
      ctx.addIssue({ code: "custom", message: "quotes" });
      return z.NEVER;
    }
    return list.map((q) => ({
      supplier_name: q.supplier,
      net_pence: q.pence.ok ? q.pence.pence! : 0,
      note: q.note || null,
      chosen: q.chosen,
    }));
  });
function jsonOf(v: string): unknown {
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
}

const answer = optional(z.enum(["yes", "no"]));
export const purchaseSchema = z
  .object({
    id: optional(id),
    seen: optional(seen),
    locationId: place,
    name: text("purchaseName", 2, 120),
    area: optional(z.enum(AREAS)),
    kind: z.enum(PURCHASE_KINDS, "purchaseKind"),
    reason: long("purchaseReason", 1000),
    plannedMonth: month("purchaseMonth"),
    neededBy: optional(day("neededBy")),
    cost: above("purchaseCost"),
    vat: pounds("vat", { min: 0 }),
    contingency: orZero("contingency"),
    yearly: pounds("yearly", { min: 1 }),
    benefitHow: long("benefitHow", 500),
    today: pounds("todayFigure", { min: 0 }),
    lifeYears: optional(life),
    budgetItem: optional(id),
    lookBackBy: optional(id),
    ...(Object.fromEntries(REPAIR_QUESTIONS.map((q) => [q, answer])) as Record<
      (typeof REPAIR_QUESTIONS)[number],
      typeof answer
    >),
    repairReason: long("repairReason", 500),
    quotes,
  })
  .transform((v, ctx) => {
    const said = REPAIR_QUESTIONS.filter((q) => v[q] !== null);
    if (said.length > 0 && said.length < REPAIR_QUESTIONS.length) {
      ctx.addIssue({ code: "custom", message: "repairAll" });
      return z.NEVER;
    }
    const pays = needsPayback(v.kind);
    return {
      ...(v.id ? { id: v.id, seen: v.seen } : {}),
      location_id: v.locationId,
      name: v.name,
      area: v.area ?? "shared",
      kind: v.kind,
      reason: v.reason,
      planned_month: v.plannedMonth,
      needed_by: v.neededBy,
      cost_pence: v.cost!,
      vat_pence: v.vat,
      contingency_pence: v.contingency,
      yearly_benefit_pence: pays ? v.yearly : null,
      benefit_how: pays ? v.benefitHow : null,
      today_pence: pays ? v.today : null,
      life_months: v.lifeYears,
      budget_item_id: v.budgetItem,
      look_back_by: v.lookBackBy,
      repair_answers: said.length
        ? (Object.fromEntries(REPAIR_QUESTIONS.map((q) => [q, v[q] === "yes"])) as RepairAnswers)
        : null,
      repair_choice_reason: v.repairReason,
      quotes: v.quotes,
    };
  });

export const MOVES = [
  "asked",
  "draft",
  "approved",
  "refused",
  "in_use",
  "closed",
  "cancelled",
] as const;
export const moveSchema = z
  .object({
    id,
    seen,
    to: z.enum(MOVES),
    reason: long("purchaseWhy", 500),
    confirm: tick,
    on: optional(day("inUseFrom")),
  })
  .refine((v) => v.reason !== null || !["refused", "cancelled"].includes(v.to), "purchaseWhy");
export const orderSchema = z.object({
  id,
  seen,
  supplier: text("supplier", 2, 120),
  net: above("amount"),
  vat: orZero("vat"),
  orderedOn: day("orderedOn"),
  payOn: optional(day("payOn")),
});
export const endOrderSchema = z.object({ order: id, how: z.enum(["finished", "cancelled"]) });
/** Empty: back to the approved cost. */
export const moneySchema = z.object({ id, seen, amount: pounds("stillNeeded", { min: 0 }) });
export const askMoreSchema = z.object({
  id,
  seen,
  amount: above("amount"),
  reason: text("purchaseWhy", 2, 500),
});
export const decideMoreSchema = z
  .object({
    id,
    seen,
    yes: z.enum(["yes", "no"]),
    reason: long("purchaseWhy", 500),
    confirm: tick,
  })
  .refine((v) => v.yes === "yes" || v.reason !== null, "purchaseWhy");
/** Without `purchase` the bill comes off the one it is on. */
export const linkBillSchema = z.object({
  bill: z.uuid("billPick"),
  purchase: optional(id),
  order: optional(id),
});
export const reviewSchema = z.object({
  id,
  months: z.enum(["6", "12"], "reviewMonths").transform(Number),
  benefit: pounds("reviewBenefit", { min: 0 }).refine((v) => v !== null, "reviewBenefit"),
  note: optional(z.string().max(500, "reviewNote")),
});

export const assetSchema = z
  .object({
    id: optional(id),
    seen: optional(z.string().max(40)),
    locationId: place,
    purchase: optional(id),
    name: text("itemName", 2, 120),
    area: optional(z.enum(AREAS)),
    boughtOn: optional(day("boughtOn")),
    inUseFrom: day("inUseFrom"),
    cost: above("purchaseCost"),
    endValue: orZero("endValue"),
    lifeYears: life,
    writtenDown: pounds("writtenDown", { min: 0 }),
    software: tick,
  })
  .refine((v) => v.endValue <= v.cost!, "endValue")
  .transform((v) => ({
    ...(v.id ? { id: v.id, seen: v.seen } : {}),
    location_id: v.locationId,
    purchase_id: v.purchase,
    name: v.name,
    area: v.area ?? "shared",
    bought_on: v.boughtOn,
    in_use_from: v.inUseFrom,
    cost_pence: v.cost!,
    end_value_pence: v.endValue,
    life_months: v.lifeYears,
    written_down_pence: v.writtenDown,
    intangible: v.software,
  }));
export const GONE = ["sold", "scrapped", "lost"] as const;
export const goneSchema = z
  .object({
    id,
    seen: z.string().max(40),
    how: z.enum([...GONE, "mistake"], "goneHow"),
    on: optional(day("goneOn")),
    sold: pounds("sold", { min: 0 }),
  })
  .refine((v) => v.how === "mistake" || v.on !== null, "goneOn")
  .refine((v) => v.how !== "sold" || v.sold !== null, "sold")
  .transform((v) => ({ ...v, sold: v.how === "sold" ? v.sold : null }));
export const keepSchema = z.object({ id });
const four = pounds("fourAmounts", { min: 0 }).refine((v) => v !== null, "fourAmounts");
export const capexCheckSchema = z.object({
  company: id,
  year: month("months"),
  opening: four,
  closing: four,
  depreciation: four,
  gone: four,
});
export const assetsFromSchema = z.object({ assetsFrom: optional(month("assetsFrom")) });
