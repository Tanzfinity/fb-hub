import { z } from "zod";
import { LEFT_OUT, MATCH_LINES } from "./import/match";
import { MAX_PAGES } from "./bill-pages";
import { ACCOUNTS_MAX_ROWS } from "./import/parse";
import { addMonths, monthOf } from "./months";
import { parsePercent, parsePounds } from "./money";
import { PAY_METHODS, PAY_MOST } from "./payments";
import {
  ACCOUNTS_IN,
  DATA_IN,
  FIGURES,
  isTypedPay,
  lineStates,
  LINE_STATES,
  OWNERS,
  SALES_FIGURES,
  SITE_PROFIT,
  type Figure,
} from "./setup";
import { AREAS, LINE_KEYS } from "./statement";
import { VIEWS, type View } from "./views";

/**
 * The Finance forms. Each failure carries the name of a message under `finance.errors`, so the person is told
 * which part to correct. The database checks everything again.
 */
export type FormValues = Record<string, FormDataEntryValue | null | undefined>;

/** The value of the property list for a cost of the business itself. */
export const WHOLE_BUSINESS = "business";

export const blank = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);
export const optional = <T extends z.ZodType>(schema: T) => z.preprocess(blank, schema.nullable());
export const tick = z
  .unknown()
  .optional()
  .transform((v) => v === "on" || v === "1");
const id = optional(z.uuid());

export const isDay = (v: string) => {
  const at = new Date(`${v}T00:00:00Z`);
  return (
    /^20\d{2}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(at.getTime()) && at.toISOString().startsWith(v)
  );
};
export const day = (message: string) => z.string(message).refine(isDay, message);
export const month = (message: string) => day(message).refine((v) => v.endsWith("-01"), message);

/** A property, or null for the whole business. An empty choice is refused. */
export const place = z
  .string("property")
  .refine((v) => v === WHOLE_BUSINESS || z.uuid().safeParse(v).success, "property")
  .transform((v) => (v === WHOLE_BUSINESS ? null : v));

export const pounds = (message: string, { min }: { min: number }) =>
  z
    .unknown()
    .optional()
    .transform((v, ctx) => {
      const read = parsePounds(typeof v === "string" ? v : null);
      if (!read.ok || (read.pence !== null && read.pence < min)) {
        ctx.addIssue({ code: "custom", message });
        return z.NEVER;
      }
      return read.pence;
    });
const cost = pounds("amount", { min: 1 }).refine((v) => v !== null, "amount");

const whole = (message: string, min: number, max: number) =>
  optional(z.coerce.number(message).int(message).min(min, message).max(max, message));

const line = z
  .enum(LINE_KEYS as [string, ...string[]], "line")
  .refine(
    (v) =>
      !v.startsWith("sales_") &&
      !v.startsWith("memo_") &&
      v !== "accounts_not_matched" &&
      v !== "agency",
    "line",
  );
const area = optional(z.enum(AREAS));
/** How many people typed wages are for. It may stay empty: then their total stays hidden from people without pay access. */
export const people = optional(
  z.coerce.number("people").int("people").min(1, "people").max(100_000, "people"),
);

// Bills and monthly costs --------------------------------------------------------------

/** Paths of uploaded pages, as JSON. The database checks that they are this person's own new files. */
const pageList = z
  .string()
  .max(4000)
  .transform((v, ctx) => {
    try {
      return z.array(z.string().max(200)).min(1).max(MAX_PAGES).parse(JSON.parse(v));
    } catch {
      ctx.addIssue({ code: "custom", message: "pages" });
      return z.NEVER;
    }
  });
/** Ids that were ticked, as JSON. */
const idList = z
  .string()
  .max(20_000)
  .transform((v, ctx) => {
    try {
      return z.array(z.uuid()).max(200).parse(JSON.parse(v));
    } catch {
      ctx.addIssue({ code: "custom", message: "join" });
      return z.NEVER;
    }
  });
export const billSchema = z
  .object({
    id,
    /** The version of the bill that the form was opened with. */
    seen: optional(z.string().max(40)),
    companyId: id,
    locationId: place,
    supplier: z.preprocess(blank, z.string("supplier").min(2, "supplier").max(120, "supplier")),
    reference: optional(z.string().max(80, "reference")),
    billDate: day("billDate"),
    dueDate: optional(day("dueDate")),
    line,
    area,
    from: optional(month("months")),
    to: optional(month("months")),
    net: cost,
    vat: pounds("vat", { min: 0 }),
    credit: tick,
    capital: tick,
    oneOff: tick,
    reason: optional(z.string().max(300, "reason")),
    note: optional(z.string().max(1000, "note")),
    people,
    /** The photo it is typed in from, and new pages of the office itself. */
    photo: optional(z.uuid()),
    pages: optional(pageList),
    sameOk: tick,
    /** What it is for: its deliveries or its repair; a credit note: the credits that it closes. */
    deliveries: optional(idList),
    repair: optional(z.uuid()),
    closes: optional(idList),
  })
  .transform((v, ctx) => {
    const from = v.from ?? monthOf(v.billDate);
    const to = v.to ?? from;
    if (to < from || to >= addMonths(from, 36)) ctx.addIssue({ code: "custom", message: "months" });
    if (v.oneOff && (v.reason ?? "").length < 2)
      ctx.addIssue({ code: "custom", message: "reason" });
    return {
      id: v.id,
      seen: v.seen,
      company_id: v.companyId,
      location_id: v.locationId,
      supplier_name: v.supplier,
      reference: v.reference,
      bill_date: v.billDate,
      due_date: v.dueDate,
      line: v.line,
      area: v.area,
      from_month: from,
      to_month: to,
      net_pence: v.net,
      vat_pence: v.vat ?? 0,
      is_credit: v.credit,
      is_capital: v.capital,
      one_off: v.oneOff,
      one_off_reason: v.oneOff ? v.reason : null,
      note: v.note,
      people: isTypedPay(v.line) ? v.people : null,
      ...(v.photo && !v.id ? { photo_id: v.photo } : {}),
      ...(v.pages ? { pages: v.pages } : {}),
      ...(v.sameOk ? { same_ok: true } : {}),
      ...(v.credit
        ? v.closes?.length
          ? { closes: v.closes }
          : {}
        : v.deliveries?.length
          ? { deliveries: v.deliveries }
          : v.repair
            ? { repair: v.repair }
            : {}),
    };
  });

/** The lines of a bill beside its delivery: what the bill says. Those that are not on it are left out. */
export const checkLinesSchema = z.object({
  bill: z.uuid(),
  seen: z.string().max(40),
  lines: z
    .string()
    .max(200_000)
    .transform((v, ctx) => {
      try {
        return z
          .array(
            z.object({
              movement_id: z.uuid(),
              quantity: z.string().regex(/^\d{1,7}(\.\d{1,3})?$/),
              unit_cost_exact: z.string().regex(/^\d{1,8}(\.\d{1,4})?$/),
            }),
          )
          .max(500)
          .parse(JSON.parse(v));
      } catch {
        ctx.addIssue({ code: "custom", message: "checkLines" });
        return z.NEVER;
      }
    }),
});
/** What a saved bill is for, chosen on its own page; nothing takes it off. */
export const joinSchema = z.object({
  bill: z.uuid(),
  seen: z.string().max(40),
  deliveries: optional(idList),
  repair: optional(z.uuid()),
  closes: optional(idList),
});
export const decideSchema = z.object({
  bill: z.uuid(),
  seen: z.string().max(40),
  lineId: z.uuid(),
  part: z.enum(["short", "price"]),
  decision: z.enum(["credit", "accept", "drop"]),
  reason: optional(z.string().max(300, "dropReason")),
  newCost: tick,
});

/** Approve a bill, send it back with a question, or answer and ask again. */
export const billDecisionSchema = z
  .object({
    bill: z.uuid(),
    seen: z.string().max(40),
    decision: z.enum(["approve", "send_back", "send"]),
    note: optional(z.string().min(2, "billNote").max(300, "billNote")),
  })
  .refine((v) => v.decision !== "send_back" || v.note, "billQuestion");

export const voidSchema = z.object({
  id: z.uuid(),
  reason: z.preprocess(blank, z.string("voidReason").min(2, "voidReason").max(300, "voidReason")),
});

export const regularCostSchema = z
  .object({
    id,
    companyId: id,
    locationId: place,
    name: z.preprocess(blank, z.string("name").min(2, "name").max(120, "name")),
    line,
    area,
    net: cost,
    from: month("firstMonth"),
    to: optional(month("months")),
    people,
    vat: pounds("vat", { min: 0 }),
    payDay: whole("payDay", 1, 31),
    payEvery: optional(z.enum(["1", "3", "6", "12"], "payEvery")),
    payMonth: whole("payMonth", 1, 12),
  })
  .transform((v, ctx) => {
    if (v.to && v.to < v.from) ctx.addIssue({ code: "custom", message: "months" });
    const every = Number(v.payEvery ?? 1);
    if (every > 1 && v.payMonth === null) ctx.addIssue({ code: "custom", message: "payMonth" });
    return {
      id: v.id,
      company_id: v.companyId,
      location_id: v.locationId,
      name: v.name,
      line: v.line,
      area: v.area,
      net_pence: v.net,
      from_month: v.from,
      to_month: v.to,
      people: isTypedPay(v.line) ? v.people : null,
      vat_pence: v.vat ?? 0,
      pay_day: v.payDay,
      pay_every: every,
      pay_month: every > 1 ? v.payMonth : null,
    };
  });

export const endCostSchema = z.object({ id: z.uuid(), lastMonth: month("lastMonth") });

// Payments of bills ----------------------------------------------------------------------

const payItem = z.object({
  bill_id: z.uuid(),
  amount_pence: z.number().int().min(1),
  /** The version of the bill that the person saw. */
  seen: z.string().max(40),
  /** Said by the person: the payment is in the accounting software too, or is not. */
  in_books: z.boolean().optional(),
});
export const payBillsSchema = z.object({
  paidOn: day("paidOn"),
  method: z.enum(PAY_METHODS, "payMethod"),
  reference: optional(z.string().max(80, "payReference")),
  items: z.string("payItems").transform((v, ctx) => {
    let sent: unknown;
    try {
      sent = JSON.parse(v);
    } catch {}
    const many = Array.isArray(sent) && sent.length > PAY_MOST;
    const items = z.array(payItem).min(1).max(PAY_MOST).safeParse(sent);
    if (items.success) return items.data;
    ctx.addIssue({ code: "custom", message: many ? "payMany" : "payItems" });
    return z.NEVER;
  }),
});
export const useCreditSchema = z.object({
  credit: z.uuid("creditPick"),
  bill: z.uuid("creditPick"),
  /** The versions of both that the person saw. */
  creditSeen: z.string().min(1).max(40),
  billSeen: z.string().min(1).max(40),
  amount: pounds("payAmount", { min: 1 }).refine((v) => v !== null, "payAmount"),
});
export const undoPaymentSchema = z.object({
  id: z.uuid(),
  reason: z.preprocess(blank, z.string("undoReason").min(2, "undoReason").max(300, "undoReason")),
});
export const owedSchema = z.object({ id: z.uuid(), owed: tick });
/** Empty: which bills are paid is not recorded. */
export const paymentsFromSchema = z.object({ paymentsFrom: optional(month("paymentsFrom")) });

// Sales of a month -----------------------------------------------------------------------

/**
 * `was_<figure>` is what the box held when the page was drawn: only what the person changed is saved, and the
 * database refuses it when somebody else has saved another amount since.
 */
export const salesSchema = z
  .looseObject({ locationId: z.uuid("property"), month: month("month") })
  .transform((v, ctx) => {
    const changes: { figure: Figure; pence: number | null; was: number | null }[] = [];
    for (const figure of SALES_FIGURES) {
      if (typeof v[figure] !== "string") continue;
      const typed = parsePounds(v[figure]);
      if (!typed.ok) {
        ctx.addIssue({ code: "custom", message: "sales" });
        return z.NEVER;
      }
      const was = parsePounds(
        typeof v[`was_${figure}`] === "string" ? String(v[`was_${figure}`]) : "",
      );
      if (was.ok && was.pence === typed.pence) continue;
      changes.push({ figure, pence: typed.pence, was: was.ok ? was.pence : null });
    }
    return { location_id: v.locationId, month: v.month, changes };
  });

// Set-up -----------------------------------------------------------------------------------

export const sourceSchema = z
  .object({
    locationId: z.uuid(),
    figure: z.enum(FIGURES),
    /** Empty: take the choice back. */
    owner: optional(z.enum(OWNERS)),
    provider: optional(
      z
        .string()
        .regex(/^[a-z][a-z0-9_]{1,40}$/)
        .refine((v) => !v.startsWith("mock_")),
    ),
    from: optional(month("month")),
    /** Only for a till that changes on another day than the 1st. */
    day: optional(day("day")),
    confirm: tick,
  })
  .transform((v) => {
    const till = v.owner === "takings";
    return {
      location_id: v.locationId,
      figure: v.figure,
      owner: v.owner,
      provider: till ? v.provider : null,
      from: (till ? v.day : null) ?? v.from,
      confirm: v.confirm,
    };
  });

export const lineSchema = z
  .object({
    locationId: place,
    line: z
      .enum(LINE_KEYS as [string, ...string[]])
      .refine(
        (v) => !v.startsWith("sales_") && !v.startsWith("memo_") && v !== "accounts_not_matched",
      ),
    state: z.enum(LINE_STATES),
    from: optional(month("month")),
    confirm: tick,
  })
  .refine((v) => lineStates(v.line, v.locationId === null).includes(v.state))
  .transform((v) => ({
    location_id: v.locationId,
    line: v.line,
    state: v.state,
    from: v.from,
    confirm: v.confirm,
  }));

const percent = z.string("percent").transform((v, ctx) => {
  const p = parsePercent(v);
  if (p.ok && p.bp !== null) return p.bp;
  ctx.addIssue({ code: "custom", message: "percent" });
  return z.NEVER;
});
const step = <K extends string>(key: K) => z.literal(key);
export const stepSchema = z
  .discriminatedUnion("step", [
    z.object({ step: step("accounts"), accountsIn: z.enum(ACCOUNTS_IN, "accountsIn") }),
    z.object({ step: step("figures"), dataIn: z.enum(DATA_IN, "dataIn") }),
    z.object({
      step: step("year"),
      yearStart: z.coerce
        .number("yearStart")
        .int("yearStart")
        .min(1, "yearStart")
        .max(12, "yearStart"),
    }),
    z.object({
      step: step("day"),
      dayEnds: z.string("dayEnds").regex(/^([01]\d|2[0-3]):[0-5]\d$/, "dayEnds"),
    }),
    z.object({ step: step("sources") }),
    z.object({ step: step("costs") }),
    z.object({ step: step("capex"), capex: pounds("capex", { min: 0 }) }),
    z.object({
      step: step("pay"),
      minPay: z.coerce.number("minPay").int("minPay").min(5, "minPay").max(1000, "minPay"),
      // Only sent by somebody who can see pay.
      pension: percent.optional(),
    }),
    z.object({ step: step("people") }),
    // Not a question of the set-up: what the first screens do until somebody chooses otherwise. "view:<role>" for each role.
    z
      .looseObject({
        step: step("overview"),
        needsFrom: pounds("needsFrom", { min: 0 }).refine(
          (v) => v !== null && v <= 100_000_000,
          "needsFrom",
        ),
        shared: tick,
        property: tick,
      })
      .transform((v, ctx) => {
        const firstViews: Record<string, View> = {};
        for (const [key, value] of Object.entries(v)) {
          const role = z.uuid().safeParse(key.replace(/^view:/, ""));
          if (!key.startsWith("view:") || !role.success || value === "") continue;
          const view = z.enum(VIEWS).safeParse(value);
          if (!view.success) {
            ctx.addIssue({ code: "custom", message: "invalid view" });
            return z.NEVER;
          }
          firstViews[role.data] = view.data;
        }
        return { ...v, firstViews };
      }),
  ])
  .transform((v) => ({
    ...(v.step === "overview"
      ? {
          needs_you_from_pence: v.needsFrom,
          site_profit_leaves_out: SITE_PROFIT.filter((k) => v[k]),
          first_views: v.firstViews,
        }
      : { step_done: v.step }),
    ...(v.step === "accounts" ? { accounts_in: v.accountsIn } : {}),
    ...(v.step === "figures" ? { data_in: v.dataIn } : {}),
    ...(v.step === "year" ? { year_start_month: v.yearStart } : {}),
    ...(v.step === "day" ? { day_ends_at: v.dayEnds } : {}),
    ...(v.step === "capex" ? { capex_min_pence: v.capex } : {}),
    ...(v.step === "pay"
      ? {
          min_pay_group: v.minPay,
          ...(v.pension === undefined ? {} : { pension_bp: v.pension }),
        }
      : {}),
  }));

// Accounts from a spreadsheet ------------------------------------------------------------

/** Matches as the form sends them ("choices": a field called "matches" would hide form.matches()), in JSON: only the changed ones. A null line takes the match away. */
const matches = z
  .string("matches")
  .transform((v, ctx) => {
    try {
      return JSON.parse(v) as unknown;
    } catch {
      ctx.addIssue({ code: "custom", message: "matches" });
      return z.NEVER;
    }
  })
  .pipe(
    z
      .array(
        z.object({
          key: z.string().min(1).max(450),
          line: z.enum([LEFT_OUT, ...MATCH_LINES]).nullable(),
          area: z.enum(AREAS),
        }),
        "matches",
      )
      .max(ACCOUNTS_MAX_ROWS, "matches"),
  );
const seen = z.string("matches").min(10, "matches").max(64, "matches");

/** Whether each row in doubt is an account or a total, by its key, in JSON. */
const answers = z
  .string()
  .optional()
  .transform((v, ctx) => {
    try {
      return JSON.parse(v || "{}") as unknown;
    } catch {
      ctx.addIssue({ code: "custom", message: "matches" });
      return z.NEVER;
    }
  })
  .pipe(z.record(z.string().max(450), z.enum(["account", "total"]), "matches"));

export const checkFileSchema = z.object({
  locationId: place,
  month: optional(month("month")),
  file: z.instanceof(File, { message: "file" }),
  answers,
});
export const importSchema = checkFileSchema.extend({
  choices: matches,
  seen,
  /** "I have checked the difference." */
  accept: tick,
  /** "These figures are for that month only, not the year so far": always needed. What it holds: confirmation(). */
  onlyMonth: z.string().trim().max(400, "matches").default(""),
  people,
});
/** How many people the wages of an import are for, without a new upload. */
export const importPeopleSchema = z.object({ id: z.uuid(), seen, people });
export const matchesSchema = z.object({ locationId: place, choices: matches, seen });
export const removeImportSchema = z.object({ id: z.uuid() });

// Closing a month --------------------------------------------------------------------------

const words = (message: string, max: number) =>
  z.string(message).trim().min(2, message).max(max, message);
/** What the person was told about wages that would stay hidden: "hidden few_people" (private.fin_release_says). */
const hiddenWages = optional(z.string().regex(/^(hidden|partly) [a-z_]+$/, "stale"));
export const closeSchema = z.object({
  locationId: place,
  month: month("month"),
  reason: optional(words("closeReason", 300)),
  confirmDays: tick,
  confirmOpenDays: tick,
  hidden: hiddenWages,
});
export const releaseSchema = z.object({
  locationId: place,
  month: month("month"),
  hidden: hiddenWages,
});
export const reopenSchema = z.object({
  locationId: place,
  month: month("month"),
  reason: words("reopenReason", 300),
});
export const closedDaysSchema = z
  .looseObject({ locationId: z.uuid("property"), reason: words("closedReason", 200) })
  .transform((v, ctx) => {
    // One tick box for each day: "day_2026-12-25".
    const days = Object.keys(v)
      .filter((k) => k.startsWith("day_"))
      .map((k) => k.slice(4))
      .sort();
    if (!days.length || days.length > 31 || !days.every(isDay)) {
      ctx.addIssue({ code: "custom", message: "closedDays" });
      return z.NEVER;
    }
    return { locationId: v.locationId, reason: v.reason, days };
  });
export const nothingSpentSchema = z.object({
  locationId: place,
  month: month("month"),
  line: z.enum(LINE_KEYS, "line"),
  /** "1": it was a mistake. */
  undo: tick,
});
export const openDaySchema = z.object({ locationId: z.uuid("property"), day: day("closedDays") });
