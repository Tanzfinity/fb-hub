import { ANYWHERE, type Unentered } from "./profit-loss";
import { isPayLine, type LineState } from "./setup";
import { isBelowEbitda, LINE_KEYS, unansweredLines, type LineKey } from "./statement";

/** A row of public.fin_profit_and_loss() without its amount: this list never needs one. */
export type MonthRow = {
  location_id: string | null;
  area: string;
  line: string;
  status: string;
  source: string;
};
const GAPS = ["choose_source", "not_connected", "missing", "not_matched", "no_company"] as const;
type Gap = (typeof GAPS)[number];
const RECORDS = ["events", "spa", "stock", "maintenance"] as const;
/**
 * Where the gap is closed: a Finance screen, or the part of Taventra Hub whose records have no amount yet (`pay`: hours
 * with no pay rate). `business`: a cost of the whole business, entered once and not for the property. `below`:
 * depreciation, interest or tax without an answer. `accounts`: the month comes from the accounts, so nothing typed
 * would count: an account has to be matched.
 */
export type Fix =
  | "sales"
  | "costs"
  | "business"
  | "below"
  | "sources"
  | "takings"
  | "pay"
  | "accounts"
  | (typeof RECORDS)[number];
export type MissingLine = {
  line: LineKey;
  status: Gap;
  source: string;
  fix: Fix;
  /** The properties without an answer: `below`, when others have one, and for a cost that is in their accounts too. */
  places?: string[];
};

/** Wages: agency staff have hours, nobody else has, and not everybody who belongs to the property is agency staff (migration 20270110100040). */
export const BESIDE_AGENCY = "beside_agency";
function fixOf(line: string, status: Gap, source: string): Fix {
  if (status === "not_matched" || source === "not_in_accounts") return "accounts";
  if (status === "no_company") return "costs";
  if (status !== "missing") return "sources";
  if (isPayLine(line))
    return source.startsWith("clock") || source === BESIDE_AGENCY ? "pay" : "sources";
  const records = RECORDS.find((r) => source.startsWith(r));
  if (records) return records;
  if (!line.startsWith("sales_")) return "costs";
  return source === "not_entered" || source === "typed" ? "sales" : "takings";
}

/**
 * Whether the month of a property, or of the business itself (null), comes from its accounts. For the business also when they
 * are only what a split leaves: see isWholeAccounts.
 */
export const usesAccounts = (rows: MonthRow[], place: string | null) =>
  rows.some((r) => r.location_id === place && /^accounts|^not_in_accounts$/.test(r.source));

/**
 * Whether accounts of the whole business count, which stand for its properties too. Not when they are only what a split in the
 * accounting software leaves with the business: those are added to the properties (migration 20270211100020). Accounts without a
 * line don't say which of the two they are; the accounts of a property never count beside those of the whole business.
 */
export const isWholeAccounts = (rows: MonthRow[]) => {
  const own = rows.filter((r) => r.location_id === null);
  if (!usesAccounts(own, null) || own.some((r) => r.source.startsWith("accounts_part")))
    return false;
  return (
    own.some((r) => r.source === "accounts") ||
    !rows.some((r) => r.location_id !== null && usesAccounts([r], r.location_id))
  );
};

/** A cost of the whole business that the accounts of a property have too (migration 20270110100040). */
export const BESIDE_ACCOUNTS = "business_and_accounts";
/** Lines that are one figure there: private.fin_line_figure(). */
const figureOf = (line: string) =>
  line.startsWith("stock_") ? "stock" : line === "employer_costs" ? "wages" : line;

/**
 * An account nobody has matched has an amount, and still leaves the month open: also for somebody it is hidden from. So does a
 * cost of the business beside the accounts of one of its companies, when nobody has said which company pays it.
 */
const statusOf = (r: MonthRow) => {
  if (r.line === "accounts_not_matched") return "not_matched";
  const counts = r.status === "ok" || r.status === "estimate";
  return counts && r.source.endsWith("_no_company") ? "no_company" : r.status;
};

/**
 * What stops the month from being complete, by property (null: the business itself), each line once. Hidden pay
 * is not missing, and a cost held by the business is not the property's to enter: neither is listed.
 */
export function missingByProperty(
  rows: MonthRow[],
  /** What the set-up says about this cost at a property that month. */
  stateOf: (place: string, line: string) => LineState = () => "used",
): Map<string | null, MissingLine[]> {
  const found = new Map<string | null, MissingLine[]>();
  for (const status of GAPS)
    for (const row of rows) {
      if (statusOf(row) !== status) continue;
      const list = found.get(row.location_id) ?? [];
      if (list.some((x) => x.line === row.line)) continue;
      const own = fixOf(row.line, status, row.source);
      const held =
        own === "costs" &&
        row.location_id &&
        stateOf(row.location_id, row.line) === "business_wide";
      const fix = held ? "business" : own;
      const places =
        row.source === BESIDE_ACCOUNTS
          ? rows
              .filter((r) => /^accounts/.test(r.source) && figureOf(r.line) === figureOf(row.line))
              .flatMap((r) => (r.location_id ? [r.location_id] : []))
              .filter((p) => !["both", "business_wide"].includes(stateOf(p, row.line)))
          : null;
      list.push({
        line: row.line as LineKey,
        status,
        source: row.source,
        fix,
        ...(places ? { places: [...new Set(places)] } : {}),
      });
      found.set(row.location_id, list);
    }
  for (const [place, list] of found) {
    // Employer costs are worked out from wages: one gap, not two.
    const wages = list.some((x) => x.line === "wages");
    found.set(
      place,
      list
        .filter((x) => !(wages && x.line === "employer_costs"))
        .sort((a, b) => LINE_KEYS.indexOf(a.line) - LINE_KEYS.indexOf(b.line)),
    );
  }
  return found;
}

/** The budget has it, and nobody entered anything: the source of such a gap. */
export const BUDGETED = "budgeted";
export const isBudgeted = (m: Pick<MissingLine, "source">) =>
  m.source === BUDGETED || m.source === ANYWHERE;
/**
 * Costs that a person can say were nothing this month. Wages too, where only agency staff work: said by somebody who can see pay, and
 * only while nobody has hours or a salary there (hours without a rate have another source).
 */
export const canBeNothing = (m: MissingLine) =>
  isBudgeted(m) ||
  (m.status === "missing" &&
    ["not_entered", "stock_not_entered", BESIDE_AGENCY].includes(m.source) &&
    (m.line === "wages" ||
      m.fix === "costs" ||
      m.fix === "stock" ||
      (m.fix === "below" && !m.places)));
/** Adds the budgeted costs that nobody entered. What is missing already is asked for once, and so are employer costs with their wages. */
export function withBudgeted(found: Map<string | null, MissingLine[]>, list: Unentered[]) {
  for (const u of list) {
    const own = found.get(u.location_id) ?? [];
    const asked = (line: string) =>
      own.some((x) => x.line === line) ||
      (isBelowEbitda(u.line) && (found.get(null) ?? []).some((x) => x.line === line));
    if (asked(u.line) || (u.line === "employer_costs" && asked("wages"))) continue;
    found.set(
      u.location_id,
      [
        ...own,
        {
          line: u.line,
          status: "missing" as const,
          source: u.anywhere ? ANYWHERE : BUDGETED,
          fix: "costs" as const,
        },
      ].sort((a, b) => LINE_KEYS.indexOf(a.line) - LINE_KEYS.indexOf(b.line)),
    );
  }
}

/**
 * Below EBITDA, what has neither been entered this month nor said not to exist, by the business or by every property
 * in use. Only for somebody who covers the whole business: the rows of the others do not show who has answered.
 */
export const unanswered = (rows: MonthRow[], inUse: string[]): MissingLine[] =>
  unansweredLines(
    rows.map((r) => ({ place: r.location_id, line: r.line, status: r.status })),
    inUse,
  ).map((u) => ({
    ...u,
    status: "missing",
    ...(usesAccounts(rows, null)
      ? { source: "not_in_accounts", fix: "accounts" }
      : { source: "not_entered", fix: "below" }),
  }));

/**
 * What to say beside a gap; messages: finance.start.why. Somebody who cannot open the set-up is never told to choose
 * something there.
 */
export function reasonFor(
  m: MissingLine,
  can: {
    manage: boolean;
    whole: boolean;
    /** Add bills and say that nothing was spent. */ enter?: boolean;
    /** Import and match accounts. */ match?: boolean;
    /** The accounts of the whole business. */ everywhere?: boolean;
  },
) {
  const inSetup = <K extends string>(key: K) => (can.manage ? key : (`${key}Ask` as const));
  if (m.status === "no_company") return can.enter ? "noCompany" : "noCompanyAsk";
  if (m.source === ANYWHERE) return "budgetedAnywhere";
  if (m.source === BUDGETED) return can.enter ? "budgeted" : "budgetedAsk";
  if (m.fix === "accounts") {
    if (m.status === "not_matched") return can.match ? "accountsMatch" : "accountsMatchAsk";
    if (!can.match) return "accountsNoneAsk";
    return can.everywhere && !isBelowEbitda(m.line) ? "accountsNoneAll" : "accountsNone";
  }
  if (m.source === "accounts_and_business") return inSetup("accountsBusiness");
  if (m.source === BESIDE_ACCOUNTS)
    return isPayLine(m.line) && !can.match ? "businessAccountsPay" : inSetup("businessAccounts");
  if (m.source === BESIDE_AGENCY) return can.enter ? "agencyOthers" : "agencyOthersAsk";
  // Where pay comes from is chosen by somebody who can see pay.
  const here = <K extends string>(key: K) =>
    isPayLine(m.line) && !can.match ? (`${key}Ask` as const) : inSetup(key);
  if (m.status === "choose_source") return here("choose_source");
  if (m.fix === "sources") return here(isPayLine(m.line) ? "payConnect" : "connect");
  if (m.source === "stock_not_entered") return "stockNone";
  if (m.fix === "business") return can.whole ? "business" : "businessAsk";
  if (m.fix === "below") return inSetup(m.places ? "belowSome" : "below");
  if (m.fix === "costs" || m.fix === "takings") return inSetup(m.fix);
  return m.fix;
}

/** Days to ask about: a type of sales that is already missing for the whole month is not asked for day by day too. */
export const daysToAsk = (days: { day: string; sales: string[] }[], gaps: MissingLine[] = []) =>
  days
    .filter((d) => d.sales.some((line) => !gaps.some((g) => g.line === line)))
    .map((d) => d.day)
    .sort();
