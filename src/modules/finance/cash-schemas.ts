import { z } from "zod";
import { parsePercent, parsePounds } from "./money";
import { blank, day, month, optional, pounds, tick } from "./schemas";
import { SALES_LINES } from "./cash-setup";

/** The forms of the cash flow. Each failure carries the name of a message under `finance.errors`. The database checks everything again. */

const id = z.uuid();
const company = z.uuid("cashCompany");
const text = (message: string, min: number, max: number) =>
  z.preprocess(blank, z.string(message).min(min, message).max(max, message));
const whole = (message: string, min: number, max: number) =>
  z.coerce.number(message).int(message).min(min, message).max(max, message);

/** A balance can be below £0: "-250", "−£1,200.50". */
export function parseBalance(typed: unknown): number | null {
  const text = typeof typed === "string" ? typed.trim() : "";
  const less = /^[-−–]\s*/.test(text) || /^£\s*[-−–]/.test(text);
  const read = parsePounds(text.replace(/[-−–]\s*/, ""));
  return !read.ok || read.pence === null ? null : less ? -read.pence || 0 : read.pence;
}

export const accountSchema = z.object({
  company,
  id: optional(id),
  name: text("accountName", 2, 60).refine(
    (v) => !/\d{6}/.test(v.replace(/[^\p{L}\d]/gu, "")),
    "accountNumber",
  ),
  overdraft: pounds("overdraft", { min: 0 }).transform((v) => v ?? 0),
  closed: tick,
});

/** One box for every account: "balance_<id>". "read_<id>": it is read from the accounting software, and can stay empty. */
export const balancesSchema = z
  .looseObject({ company, day: day("balanceDay"), hasDay: z.enum(["yes", "no"], "balanceHasDay") })
  .transform((v, ctx) => {
    const items: { account_id: string; amount_pence: number }[] = [];
    for (const [key, value] of Object.entries(v)) {
      const account = z.uuid().safeParse(key.replace(/^balance_/, ""));
      if (!key.startsWith("balance_") || !account.success) continue;
      if (v[`read_${account.data}`] && String(value).trim() === "") continue;
      const pence = parseBalance(value);
      if (pence === null) {
        ctx.addIssue({ code: "custom", message: "balance" });
        return z.NEVER;
      }
      items.push({ account_id: account.data, amount_pence: pence });
    }
    if (!items.length) ctx.addIssue({ code: "custom", message: "balance" });
    return { company: v.company, day: v.day, hasDay: v.hasDay === "yes", items };
  });

const percent = z
  .unknown()
  .optional()
  .transform((v, ctx) => {
    const p = parsePercent(typeof v === "string" ? v : "");
    if (p.ok) return p.bp;
    ctx.addIssue({ code: "custom", message: "percent" });
    return z.NEVER;
  });
const part = <K extends string>(key: K) => z.literal(key);
const PAID_BY = z.enum(["direct_debit", "transfer"]);

/** One question of the set-up. An empty choice takes the answer back: "Not yet". */
export const cashSettingsSchema = z
  .discriminatedUnion("part", [
    z.object({ part: part("sales"), company, from: optional(z.enum(["budget", "recent"])) }),
    z.object({
      part: part("pay"),
      company,
      every: optional(z.enum(["month", "four_weeks", "two_weeks", "week"])),
      payDay: optional(whole("cashPayDay", 1, 31)),
      payStart: optional(day("cashPayStart")),
    }),
    z.object({
      part: part("vat"),
      company,
      scheme: optional(z.enum(["none", "standard", "cash", "other"])),
      every: optional(z.enum(["1", "3"])),
      quarter: optional(z.enum(["1", "2", "3"])),
      paidBy: optional(PAID_BY),
    }),
    z.object({ part: part("lowest"), company, lowest: pounds("lowest", { min: 0 }) }),
    z.object({
      part: part("days"),
      company,
      card: whole("cardDays", 0, 14),
      supplier: whole("supplierDays", 0, 120),
    }),
    z.object({
      part: part("hmrc"),
      company,
      share: percent,
      every: z.enum(["month", "quarter"]),
      paidBy: optional(PAID_BY),
    }),
    z.looseObject({ part: part("rates"), company }),
    z.object({
      part: part("tips"),
      company,
      owed: pounds("tips", { min: 0 }),
      on: optional(day("tipsDay")),
    }),
  ])
  .transform((v, ctx): { company: string; p: Record<string, unknown> } => {
    const no = (message: string) => {
      ctx.addIssue({ code: "custom", message });
      return z.NEVER;
    };
    const of = (p: Record<string, unknown>) => ({ company: v.company, p });
    switch (v.part) {
      case "sales":
        return of({ sales_from: v.from });
      case "pay": {
        const monthly = v.every === "month";
        if (monthly && v.payDay === null) return no("cashPayDay");
        if (v.every && !monthly && v.payStart === null) return no("cashPayStart");
        return of({
          pay_every: v.every,
          pay_day: monthly ? v.payDay : null,
          pay_start: v.every && !monthly ? v.payStart : null,
        });
      }
      case "vat": {
        const worked = v.scheme === "standard" || v.scheme === "cash";
        const every = Number(v.every ?? 3);
        if (worked && every === 3 && v.quarter === null) return no("vatQuarter");
        return of({
          vat_scheme: v.scheme,
          vat_every: every,
          vat_quarter: worked && every === 3 ? Number(v.quarter) : null,
          vat_paid_by: worked ? v.paidBy : null,
        });
      }
      case "lowest":
        return of({ lowest_pence: v.lowest });
      case "days":
        return of({ card_days: v.card, supplier_days: v.supplier });
      case "hmrc":
        return of({ hmrc_share_bp: v.share, hmrc_every: v.every, hmrc_paid_by: v.paidBy });
      case "rates": {
        const rates: Record<string, number> = {};
        for (const line of SALES_LINES) {
          const typed = (v as Record<string, unknown>)[`rate_${line}`];
          const p = parsePercent(typeof typed === "string" ? typed : "");
          if (!p.ok || p.bp === null) return no("percent");
          rates[line] = p.bp;
        }
        return of({ sales_vat_bp: rates });
      }
      case "tips":
        if (v.owed !== null && v.on === null) return no("tipsDay");
        // an empty amount takes away the one of that day
        return of({ tips_owed_pence: v.owed, tips_on: v.on });
    }
  });

export const PLAN_KINDS = [
  "loan",
  "company_tax",
  "owner",
  "new_money",
  "vat_return",
  "other",
] as const;
export type PlanKind = (typeof PLAN_KINDS)[number];
export const REPEATS = ["once", "week", "month", "quarter", "year"] as const;
/** Which way the money goes, where the kind says it; null: the person says it. */
export const planWay = (kind: PlanKind): "in" | "out" | null =>
  kind === "loan" || kind === "company_tax" ? "out" : kind === "new_money" ? "in" : null;

export const planSchema = z
  .object({
    company,
    id: optional(id),
    name: text("planName", 2, 120),
    kind: z.enum(PLAN_KINDS, "planKind"),
    way: optional(z.enum(["in", "out"])),
    amount: pounds("planAmount", { min: 1 }).refine((v) => v !== null, "planAmount"),
    firstOn: day("planDay"),
    repeats: z.enum(REPEATS, "planRepeats").default("once"),
    lastOn: optional(day("planLast")),
    vatPeriod: optional(month("vatPeriod")),
  })
  .transform((v, ctx) => {
    const no = (message: string) => {
      ctx.addIssue({ code: "custom", message });
      return z.NEVER;
    };
    const way = planWay(v.kind) ?? v.way;
    if (!way) return no("planWay");
    const vat = v.kind === "vat_return";
    if (vat && !v.vatPeriod) return no("vatPeriod");
    const repeats = vat ? "once" : v.repeats;
    const last = repeats === "once" ? null : v.lastOn;
    if (last && last < v.firstOn) return no("planLast");
    return {
      company: v.company,
      p: {
        ...(v.id ? { id: v.id } : {}),
        name: v.name,
        kind: v.kind,
        money_in: way === "in",
        amount_pence: v.amount!,
        first_on: v.firstOn,
        repeats,
        last_on: last,
        vat_period: vat ? v.vatPeriod : null,
      },
    };
  });

export const endPlanSchema = z.object({ id });
export const tickSchema = z.object({
  company,
  key: z.string().regex(/^[a-z_]{2,30}(:[0-9a-f-]{36})?$/),
  due: day("day"),
  left: z.enum(["yes", "no"]).transform((v) => v === "yes"),
});
export const expectSchema = z.object({ invoice: id, on: optional(day("expectedOn")) });
