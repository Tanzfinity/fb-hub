import { z } from "zod";
import type { ModuleKey } from "@/core/modules";
import { AREAS, type Area } from "./statement";

/** What public.fin_setup() returns (migration 20270110100020), and what the screens work out from it. Pure. */

export const FIGURES = [
  "sales_rooms",
  "sales_food_drink",
  "sales_events",
  "sales_spa",
  "sales_other",
  "stock",
  "cleaning",
  "repairs",
  "wages",
  "agency",
] as const;
export type Figure = (typeof FIGURES)[number];
export const SALES_FIGURES = FIGURES.filter((f) => f.startsWith("sales_"));

export const OWNERS = [
  "takings",
  "events",
  "spa",
  "stock",
  "maintenance",
  "clock",
  "typed",
  "bills",
  "none",
] as const;
export type Owner = (typeof OWNERS)[number];
/** `both`: used here, and the whole business has another cost on the same line. */
export const LINE_STATES = ["used", "not_used", "business_wide", "both"] as const;
export type LineState = (typeof LINE_STATES)[number];
export const ACCOUNTS_IN = [
  "xero",
  "quickbooks",
  "sage",
  "sage_50",
  "other",
  "accountant",
  "spreadsheet",
  "none",
] as const;
export const DATA_IN = ["typed", "spreadsheet"] as const;

/** The groups that a business can leave out of the profit that a property's manager controls. */
export const SITE_PROFIT = ["shared", "property"] as const;

/** A choice "from the beginning" is stored with this day. */
export const FROM_THE_BEGINNING = "2000-01-01";

export type SetupLine = { key: string; section: string; by_area: boolean; needed: boolean };
export type LineChoice = { line: string; from_month: string; state: LineState };
export type FinanceLocation = {
  id: string;
  name: string;
  company_id: string | null;
  not_used: string[];
  business_wide: string[];
  line_choices: LineChoice[];
  /** As it is today. `chosen` is false while the business has not said. */
  sources: Partial<
    Record<Figure, { owner: Owner; provider: string | null; connected: boolean; chosen: boolean }>
  >;
  choices: { figure: Figure; from_day: string; owner: Owner; provider: string | null }[];
  /** The real systems that have sent sales. */
  providers: string[];
};
/** A property that is closed for good, with the last month that counts. */
export type ClosedLocation = FinanceLocation & { last_month: string };
export type FinanceSetup = {
  whole_business: boolean;
  /** How many months from now a cost can be entered for: the forms, the pages and the database share it. */
  months_ahead: number;
  sees_pay: boolean;
  settings: {
    accounts_in: (typeof ACCOUNTS_IN)[number] | null;
    data_in: (typeof DATA_IN)[number];
    year_start_month: number;
    day_ends_at: string;
    capex_min_pence: number | null;
    /** Wages of fewer people than this stay hidden. 5 or more; only pay access lowers it. */
    min_pay_group: number;
    /** The employer's pension contribution in every wage total, in hundredths of a per cent. Only pay access changes it. */
    pension_bp: number;
    /** From how much a difference to the budget is listed under "Needs you". */
    needs_you_from_pence: number;
    /** The groups that are not in the profit that a property's manager controls. */
    site_profit_leaves_out: (typeof SITE_PROFIT)[number][];
    /** The first screen of a role, by the id of the role: a layout, never access (views.ts). */
    first_views: Record<string, string>;
    /** From this month the business records which bills are paid; null: it doesn't. */
    payments_from: string | null;
    /** From this month depreciation comes from the list of what the business owns; null: it is typed. */
    assets_from: string | null;
    set_up_at: string | null;
    steps_done: string[];
  };
  companies: { id: string; name: string; archived: boolean }[];
  /** Depreciation, interest and tax of the business itself. */
  line_choices: LineChoice[];
  locations: FinanceLocation[];
  closed_locations: ClosedLocation[];
  lines: SetupLine[];
};

/** The properties that count in a month: a closed one up to its last month. */
export const locationsIn = (s: FinanceSetup, month: string): FinanceLocation[] => [
  ...s.locations,
  ...s.closed_locations.filter((l) => month <= l.last_month),
];

/** The properties of a list. A closed one is there only when the address asks for it, to finish its months. */
export const locationsFor = (s: FinanceSetup, asked: unknown): FinanceLocation[] => [
  ...s.locations,
  ...s.closed_locations.filter((l) => l.id === asked),
];

// The set-up ---------------------------------------------------------------------------

/** One question each. */
export const STEPS = [
  "accounts",
  "figures",
  "year",
  "day",
  "sources",
  "costs",
  "capex",
  "pay",
  "people",
] as const;
export type Step = (typeof STEPS)[number];
/** The steps about one property: all that somebody who does not cover the whole business may answer. */
const PROPERTY_STEPS: readonly Step[] = ["sources", "costs"];

export const setupSteps = (s: FinanceSetup): readonly Step[] =>
  s.whole_business ? STEPS : PROPERTY_STEPS;

/** The first step that nobody has answered yet; null when all are. */
export const nextStep = (s: FinanceSetup): Step | null =>
  setupSteps(s).find((step) => !s.settings.steps_done.includes(step)) ?? null;

// Who counts a figure ------------------------------------------------------------------

/** The choice that holds on a day, or null when the business has not said. */
export function sourceAt(location: FinanceLocation, figure: Figure, day: string) {
  return (
    location.choices
      .filter((c) => c.figure === figure && c.from_day <= day)
      .sort((a, b) => a.from_day.localeCompare(b.from_day))
      .at(-1) ?? null
  );
}

const NEEDS: Partial<Record<Owner, readonly ModuleKey[]>> = {
  takings: ["rota"],
  events: ["events"],
  spa: ["spa"],
  stock: ["stock"],
  maintenance: ["maintenance"],
  clock: ["hr_pay", "time_attendance"],
};

/** Which sources can count a figure. A part that is switched off is offered only when it is chosen now. */
export function ownerChoices(
  figure: Figure,
  modules: ReadonlySet<ModuleKey>,
  current?: Owner,
): Owner[] {
  const all: Owner[] = figure.startsWith("sales_")
    ? [
        "takings",
        ...(figure === "sales_events" ? (["events"] as const) : []),
        ...(figure === "sales_spa" ? (["spa"] as const) : []),
        "typed",
        "none",
      ]
    : figure === "repairs"
      ? ["maintenance", "bills", "none"]
      : figure === "wages" || figure === "agency"
        ? ["clock", "bills", "none"]
        : ["stock", "bills", "none"];
  return all.filter((o) => o === current || (NEEDS[o] ?? []).every((m) => modules.has(m)));
}

const counted = z.object({
  name: z.string().nullable(),
  reference: z.string().nullish(),
  line: z.string(),
  from_month: z.string(),
  to_month: z.string().nullable(),
});
const stops = z.object({
  bills: z.array(counted).default([]),
  regular_costs: z.array(counted).default([]),
  sales_months: z.array(z.string()).default([]),
  more: z.number().default(0),
  pay_costs: z.boolean().default(false),
  /** Choices with a later start that the new one would replace. */
  later: z
    .array(z.object({ from: z.string(), choice: z.string(), provider: z.string().nullish() }))
    .default([]),
});
/** What a change in the set-up would undo: amounts that stop counting, and choices with a later start. */
export type Stops = z.infer<typeof stops>;

/**
 * The list in the detail of the refusal of fin_set_source() or fin_set_not_used(); null when it was refused for
 * another reason.
 */
export function parseStops(error: { code: string; details: string | null }): Stops | null {
  if (error.code !== "22023" || !error.details) return null;
  try {
    const read = stops.safeParse(JSON.parse(error.details)).data;
    const some = read && Object.values(read).some((v) => (Array.isArray(v) ? v.length : v));
    return some ? read : null;
  } catch {
    return null;
  }
}

// Cost lines -------------------------------------------------------------------------------

export function lineStateAt(choices: LineChoice[], line: string, month: string): LineState {
  return (
    choices
      .filter((c) => c.line === line && c.from_month <= month)
      .sort((a, b) => a.from_month.localeCompare(b.from_month))
      .at(-1)?.state ?? "used"
  );
}

/** Wages, employer costs and agency staff. */
export const isPayLine = (line: string) =>
  line === "wages" || line === "employer_costs" || line === "agency";

/** The costs other than pay that this person can use. */
export const costLines = (s: FinanceSetup): SetupLine[] =>
  s.lines.filter(
    (l) =>
      l.section !== "sales" &&
      !isPayLine(l.key) &&
      // It comes from the list of what the business owns, or from the accounts.
      l.key !== "asset_sales" &&
      (l.section !== "below" || s.whole_business),
  );

/** Wages that are typed in as a bill or a monthly cost. They say how many people they are for. */
export const isTypedPay = (line: string) => line === "wages" || line === "employer_costs";

/**
 * The lines a bill or a monthly cost can go on, for this person: wages only for somebody who can see pay (the database
 * checks it). Agency staff are not entered here yet.
 */
export const billLines = (s: FinanceSetup): SetupLine[] => [
  ...costLines(s),
  ...(s.sees_pay ? s.lines.filter((l) => isTypedPay(l.key)) : []),
];

/**
 * Pay in the set-up of a property, for somebody who can see it. Where pay comes from is a source; the only question here
 * is whether the property and the whole business both pay it (`both`).
 */
export const payLines = (s: FinanceSetup): SetupLine[] =>
  s.sees_pay ? s.lines.filter((l) => isPayLine(l.key)) : [];
/** What can be said about a cost at a place. */
export const lineStates = (line: string, isBusiness: boolean): readonly LineState[] =>
  isBusiness ? ["used", "not_used"] : isPayLine(line) ? ["used", "both"] : LINE_STATES;

/**
 * The lines an account can be matched to, for somebody who can see pay. Company tax belongs to the company, so it is
 * never in the accounts of one property.
 */
export const accountLines = (s: FinanceSetup, property: string | null): SetupLine[] =>
  s.lines.filter(
    (l) => (l.section !== "below" || s.whole_business) && !(l.key === "tax" && property !== null),
  );

export const areaChoices = (byArea: boolean): readonly Area[] => (byArea ? AREAS : ["shared"]);
