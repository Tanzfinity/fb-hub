import { AREAS, LINE_KEYS, type Area, type LineKey } from "../statement";

/**
 * Which line of the profit and loss an account belongs to. Pure. A suggestion comes from the account's own words
 * and is shown as one: nothing counts on a line until a person has confirmed the import.
 */

/** Not part of this profit and loss: bank, VAT, money owed. It does not count, and is listed as left out. */
export const LEFT_OUT = "left_out";
export type MatchLine = LineKey | typeof LEFT_OUT;
export type Match = { line: MatchLine; area: Area };

/** The lines an account can go on. */
export const MATCH_LINES = LINE_KEYS.filter(
  (k) => !k.startsWith("memo_") && k !== "accounts_not_matched",
);

const AREA_OF: Partial<Record<LineKey, Area>> = {
  sales_rooms: "rooms",
  sales_food_drink: "food_drink",
  sales_events: "events",
  sales_spa: "spa",
  sales_other: "other",
};
/** Lines that belong to a part of the business, which the person can change (migration 20270110100020, by_area). */
const BY_AREA: ReadonlySet<string> = new Set<LineKey>([
  "stock_food",
  "stock_drink",
  "stock_other",
  "wages",
  "employer_costs",
  "agency",
  "laundry",
  "guest_supplies",
  "commissions",
  "card_fees",
  "music_entertainment",
  "other_direct",
]);
export const hasArea = (line: string) => BY_AREA.has(line);
export const isArea = (v: unknown): v is Area => AREAS.includes(v as Area);

/** The line with its part of the business: the only one it can have, else the one given, else shared. */
export const matchOf = (line: MatchLine, area: Area = "shared"): Match => ({
  line,
  area: line === LEFT_OUT ? "shared" : (AREA_OF[line] ?? (hasArea(line) ? area : "shared")),
});

export const isIncome = (line: string | null) =>
  line !== null && (line.startsWith("sales_") || line === "interest_received");

/**
 * What an account does to the profit. `assumed`: the file did not say whether it is income or a cost, so it is
 * kept as a cost and turns round on an income line. What selling something brought can be either, so it does not turn.
 * Mirrors private.fin_account_effect().
 */
export function effectOf(pence: number, assumed: boolean, line: string | null): number {
  if (line === LEFT_OUT) return 0;
  return assumed && isIncome(line) && pence !== 0 ? -pence : pence;
}

const INCOME =
  /^(?:(?:other|operating|trading|total)\s+)*(?:income|turnover|sales|revenues?|takings)\b/i;
const COST =
  /\bcosts?\b|expens|overhead|expenditure|^less\b|^purchases\b|administrati|^tax|marketing/i;
/** Whether a heading or an account type is about income or costs; null when it does not say. */
export function kindOfHeading(text: string | null): "income" | "cost" | null {
  if (!text) return null;
  const income = INCOME.test(text.trim());
  const cost = COST.test(text.trim());
  if (income && cost) return /expens/i.test(text) && /income/i.test(text) ? null : "cost";
  return income ? "income" : cost ? "cost" : null;
}

/** Whether an account's own words are about income or a cost: only to choose between two ways to read a file. */
export function kindOfName(name: string): "income" | "cost" | null {
  if (/\b(sales|turnover|revenue|takings)\b/i.test(name) && !/\b(costs?|purchases)\b/i.test(name))
    return "income";
  const line = suggest({ name, heading: null })?.line;
  return !line || line === LEFT_OUT ? null : isIncome(line) ? "income" : "cost";
}

type Rule = [RegExp, MatchLine, Area?];
const SOLD: Rule = [
  /\b(profits?|gains?|loss(es)?)\b.*\b(disposals?|sale of)\b.*\b(assets?|equipment|furniture|vehicles?|property)\b/i,
  "asset_sales",
];
/** The first that fits. Only plain cases: a wrong guess costs more than none. */
const COSTS: Rule[] = [
  [/\bagency\b/i, "agency"],
  [
    /\bemployer'?s'?\b.*\b(ni|nic|national insurance|pension)|\b(ni|nic|pensions?)\b(?!.*received)/i,
    "employer_costs",
  ],
  [/\b(wages?|salary|salaries|payroll|statutory sick pay)\b/i, "wages"],
  [/\bcommissions?\b/i, "commissions", "rooms"],
  [/\b(card|merchant)\b.*\b(fees?|charges?)\b/i, "card_fees"],
  [/\b(laundry|linen)\b/i, "laundry", "rooms"],
  [/\b(guest supplies|toiletries)\b/i, "guest_supplies", "rooms"],
  [/\b(music|entertainment)\b(?!.*(client|staff))/i, "music_entertainment", "food_drink"],
  [/\bcorporation tax\b/i, "tax"],
  [/\bbusiness rates\b|^rates$/i, "business_rates"],
  [/\binsurance\b/i, "insurance"],
  [/^rent\b(?!.*(receiv|income))/i, "rent"],
  [/\bmanagement fees?\b/i, "management_fees"],
  [/\bdepreciation\b(?!.*accumulated)/i, "depreciation"],
  [/\bamortisation\b/i, "amortisation"],
  [/\binterest\b.*\b(received|receivable|income)\b/i, "interest_received"],
  [/\binterest\b/i, "interest_paid"],
  [
    /\b(gas|electric|electricity|heat|water|energy|utilities)\b(?!.*(repair|service))|\blight and heat|\blight, power/i,
    "energy",
  ],
  [/\bcleaning\b/i, "cleaning"],
  [/\b(repairs?|maintenance)\b/i, "repairs"],
  [/\b(accountancy|accountants?|audit|legal|professional)\b/i, "professional_fees"],
  [/\b(advertising|marketing)\b/i, "marketing"],
  [/\b(software|computers?|it costs|subscriptions)\b/i, "it"],
  [/\btraining\b/i, "training"],
  [/\b(stationery|postage|telephone|printing)\b/i, "admin"],
];
const STOCK: Rule[] = [
  [/\b(wine|beer|spirits?|drinks?|beverages?|liquor|wet)\b/i, "stock_drink", "food_drink"],
  [/\bfood\b/i, "stock_food", "food_drink"],
];
const SALES: Rule[] = [
  [/\b(rooms?|accommodation|bedrooms?)\b/i, "sales_rooms"],
  [/\b(food|drinks?|beverages?|bar|restaurant|wine|beer)\b/i, "sales_food_drink"],
  [/\b(events?|weddings?|conferences?|functions?|banquet(ing)?)\b/i, "sales_events"],
  [/\b(spa|treatments?)\b/i, "sales_spa"],
];
/**
 * Money held or owed, never part of a profit. Only when it is the whole name: "Bank charges" and "Bank account fees" are
 * costs, and a heading proves nothing. A wrong guess here would take a cost out of the profit.
 */
const HELD =
  /^(?:(?:business\s+)?bank(?:\s+(?:current|deposit|savings))?(?:\s+account)?|(?:business\s+)?(?:current|deposit|savings)\s+account|petty\s+cash|cash\s+(?:at|in)\s+(?:the\s+)?bank(?:\s+and\s+in\s+hand)?|(?:trade\s+|other\s+|sundry\s+)?(?:debtors?|creditors?)|trade\s+(?:receivables|payables)|vat(?:\s+(?:liability|input|output|on\s+(?:sales|purchases)))|(?:vat|paye(?:\s*(?:\/|and|&)\s*nic?)?|wages|net\s+wages|pension)\s+control|accumulated\s+depreciation|share\s+capital|retained\s+(?:earnings|profits?)|opening\s+stock\s+balance)(?:\s+(?:control|ledger))?(?:\s+account)?$/i;

/** The likely line, or null when the words do not say. */
export function suggest(a: { name: string; heading: string | null }): Match | null {
  const first = (rules: Rule[]) => {
    const rule = rules.find(([words]) => words.test(a.name));
    return rule ? matchOf(rule[1], rule[2]) : null;
  };
  if (HELD.test(a.name.trim())) return matchOf(LEFT_OUT);
  if (SOLD[0].test(a.name)) return matchOf(SOLD[1]);
  const kind = kindOfHeading(a.heading);
  const saysSales = /\b(sales|income|revenue|takings|turnover)\b/i.test(a.name);
  if (kind === "income" || (kind === null && saysSales && !/\bcosts?\b/i.test(a.name))) {
    if (/\binterest\b/i.test(a.name)) return matchOf("interest_received");
    return first(SALES);
  }
  if (saysSales && !/\binterest\b/i.test(a.name)) return null;
  const bought =
    /\b(purchases?|cost|stock)\b/i.test(a.name) || /cost of sales/i.test(a.heading ?? "");
  return (bought && first(STOCK)) || first(COSTS);
}
