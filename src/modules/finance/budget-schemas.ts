import { z } from "zod";
import { driverKind, isDriven, SALES_DRIVERS, STARTS, type SalesDriver } from "./budget";
import { parseAmount } from "./import/parse";
import { parsePercent, parsePounds } from "./money";
import { blank, month, optional, people, place, tick } from "./schemas";
import { AREAS, LINE_KEYS, type LineKey } from "./statement";

/** The budget forms. Each failure carries the name of a message under `finance.errors`. */
const id = z.uuid();
const area = z.enum(AREAS, "line");
const reason = optional(z.string().min(2, "budgetReason").max(300, "budgetReason"));
const name = z.preprocess(blank, z.string("budgetName").min(2, "budgetName").max(80, "budgetName"));
const MONTHS = Array.from({ length: 12 }, (_, i) => i);
const text = (v: unknown) => (typeof v === "string" ? v : "");

export const startSchema = z.object({
  locationId: place,
  year: z.coerce.number("year").int("year").min(2000, "year").max(2100, "year"),
  name,
  from: z.enum(STARTS, "budgetFrom"),
  budgetId: optional(z.uuid()),
  reason,
});

/** One box of a driver as a whole number, pence or hundredths of a per cent; undefined when it can't be read. */
export function readDriver(driver: SalesDriver, typed: string): number | null | undefined {
  const kind = driverKind(driver);
  if (kind === "pounds") {
    const p = parsePounds(typed);
    return p.ok ? p.pence : undefined;
  }
  if (kind === "percent") {
    const p = parsePercent(typed);
    return p.ok ? p.bp : undefined;
  }
  const plain = typed.trim().replace(/,(?=\d{3}(\D|$))/g, "");
  if (plain === "") return null;
  return /^\d{1,7}$/.test(plain) ? Number(plain) : undefined;
}
/** A month of a line in pence: it may be less than nothing, as a credit is. */
export function readMonth(typed: string): number | null | undefined {
  const p = parseAmount(typed);
  return p.ok ? p.pence : undefined;
}

export const budgetLineSchema = z
  .looseObject({
    id,
    area: z.enum([...AREAS, "business"], "line"),
    line: z.enum(LINE_KEYS as [string, ...string[]], "line"),
    how: z.enum(["typed", "drivers", "share"], "line"),
    seen: optional(z.coerce.number().int().min(0)),
    replace: tick,
    remove: tick,
  })
  .transform((v, ctx) => {
    const fail = (message: string) => {
      ctx.addIssue({ code: "custom", message });
      return z.NEVER;
    };
    const line = v.line as LineKey;
    const base = { area: v.area, line, seen: v.seen };
    const done = (more: Record<string, unknown>) => ({
      id: v.id,
      replace: v.replace,
      line: { ...base, ...more },
    });
    if (v.remove) return done({ remove: true });
    if (v.how === "typed") {
      const months = MONTHS.map((i) => readMonth(text(v[`m${i}`])));
      if (months.includes(undefined)) return fail("budgetAmount");
      return done({ how: v.how, months });
    }
    if (v.how === "share") {
      const share = parsePercent(text(v.share));
      if (!share.ok || share.bp === null) return fail("percent");
      return done({ how: v.how, share_bp: share.bp });
    }
    if (!isDriven(line)) return fail("line");
    const drivers: Record<string, (number | null)[]> = {};
    for (const d of SALES_DRIVERS[line]) {
      const values = MONTHS.map((i) => readDriver(d, text(v[`${d}_${i}`])));
      if (values.includes(undefined))
        return fail(
          { count: "budgetCount", pounds: "budgetAmount", percent: "percent" }[driverKind(d)],
        );
      drivers[d] = values as (number | null)[];
    }
    return done({ how: v.how, drivers });
  });

/** The rises that the form shows; pay and the number of people only when it has them. */
export const assumptionsSchema = z
  .looseObject({ id, name, seen: z.coerce.number().int().min(0), people })
  .transform((v, ctx) => {
    const p: Record<string, string | number | null> = { name: v.name, seen: v.seen };
    for (const key of ["price_rise", "energy_rise", "pay_rise"] as const) {
      if (v[key] === undefined) continue;
      const rise = parsePercent(text(v[key]));
      const from = month("riseFrom").safeParse(v[`${key}_from`]);
      if (!rise.ok) ctx.addIssue({ code: "custom", message: "percent" });
      else if (rise.bp && !from.success) ctx.addIssue({ code: "custom", message: "riseFrom" });
      else {
        p[`${key}_bp`] = rise.bp || null;
        if (rise.bp) p[`${key}_from`] = from.data!;
      }
    }
    if (v.pay_rise !== undefined) p.wage_people = v.people;
    return { id: v.id, p };
  });

export const purchaseSchema = z
  .object({
    id,
    item: optional(z.uuid()),
    remove: tick,
    name: z.preprocess(blank, z.string().nullable()),
    month: z.string().optional(),
    area: area.optional(),
    amount: z.string().optional(),
  })
  .transform((v, ctx) => {
    if (v.remove) return { id: v.id, p: { id: v.item, remove: true } };
    const amount = parsePounds(v.amount);
    const at = month("month").safeParse(v.month);
    const fail = (message: string) => {
      ctx.addIssue({ code: "custom", message });
      return z.NEVER;
    };
    if (!v.name || v.name.length < 2 || v.name.length > 120) return fail("purchaseName");
    if (!at.success) return fail("month");
    if (!amount.ok || !amount.pence) return fail("amount");
    return {
      id: v.id,
      p: {
        id: v.item,
        name: v.name,
        month: at.data,
        area: v.area ?? "shared",
        amount_pence: amount.pence,
      },
    };
  });

/** Who fills in a part: "rooms|department|person". Without a person nobody is asked any more. */
export const askSchema = z.object({ id, who: z.string("budgetPerson") }).transform((v, ctx) => {
  const [part, department = "", person = ""] = v.who.split("|");
  const at = area.safeParse(part);
  const both = [department, person].map((x) => z.uuid().safeParse(x).success);
  if (!at.success || (both.includes(false) && (department || person))) {
    ctx.addIssue({ code: "custom", message: "budgetPerson" });
    return z.NEVER;
  }
  return { id: v.id, area: at.data, department: department || null, person: person || null };
});
/** The revision on the page. */
const seen = z.preprocess(blank, z.coerce.number("stale").int("stale").min(1, "stale"));
export const readySchema = z.object({
  id,
  area,
  ready: tick,
  seen: optional(z.coerce.number().int()),
});
export const moveSchema = z.object({
  id,
  to: z.enum(["send", "takeBack", "return", "approve"]),
  reason,
  confirm: tick,
  seen,
});
export const deleteBudgetSchema = z.object({ id, seen });
export const toRotaSchema = z.object({ id, replace: tick });
export const importBudgetSchema = z.object({
  id,
  file: z.instanceof(File, { message: "file" }),
});
