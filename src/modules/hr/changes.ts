/**
 * Changes that affect people: shapes, and the days of collective consultation in Great Britain. Pure.
 * The numbers come from private.hr_changes_rules, each with its day and source. Nothing here says
 * that a dismissal can go ahead.
 */
export const CHANGE_KINDS = [
  "redundancy",
  "new_structure",
  "transfer",
  "hours_or_terms",
  "moving",
  "other",
] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];

export type ChangeRule = {
  from: string;
  /** False: the law gives a month, the day isn't published. */
  exact: boolean;
  least: number;
  large: number;
  days: number;
  days_large: number;
  /** The redundancies of the whole business count as well. */
  whole_business: boolean;
  /** Null: that number isn't published. */
  whole_least: number | null;
  source: string;
  checked_on: string;
};

export type ChangeRow = {
  id: string;
  kind: ChangeKind;
  title: string | null;
  state: "open" | "closed";
  opened_on: string;
  closed_on: string | null;
  location: string | null;
  new: boolean;
  next_on: string | null;
};
export type ChangeStep = {
  id: string;
  key: "reasons" | "solicitor" | "representatives" | "rps" | "meetings" | null;
  title: string | null;
  on: string | null;
  done: boolean;
};
export type ChangePlan = Omit<ChangeRow, "new" | "next_on"> & {
  version: number;
  today: string;
  people_here: number | null;
  people_whole: number | null;
  starts_on: string | null;
  first_on: string | null;
  held: boolean;
  rules: ChangeRule[];
  people: { id: string; user_id: string | null; name: string }[];
  handlers: { user_id: string; name: string; me: boolean; able: boolean }[];
  can_add: { user_id: string; name: string }[];
  steps: ChangeStep[];
  notes: { id: string; text: string; by: string; at: string }[];
  log: { by: string; what: string; detail: string | null; at: string }[];
};

const plusDays = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** The rule in force on the later of today and the first day somebody would leave. */
export function ruleOn(
  rules: readonly ChangeRule[],
  { today, first }: { today: string; first: string | null },
) {
  const day = first && first > today ? first : today;
  return rules.filter((r) => r.from <= day).at(-1);
}

type Counts = { here: number | null; whole: number | null; starts: string | null };

/** The days the law sets for these numbers. Null while there is no number: nothing is made up. */
export function consultation(rule: ChangeRule, { here, whole, starts }: Counts) {
  if (here === null) return null;
  const byWhole =
    rule.whole_business && rule.whole_least !== null && (whole ?? 0) >= rule.whole_least;
  const days =
    here >= rule.large ? rule.days_large : here >= rule.least || byWhole ? rule.days : null;
  return {
    days,
    earliest: days && starts ? plusDays(starts, days) : null,
    /** From April 2027 the whole business can set the days too, and here nobody can say yet. */
    wholeUnknown:
      rule.whole_business &&
      here < rule.least &&
      (whole === null || (rule.whole_least === null && whole >= rule.least)),
  };
}

export type ChangeWarning = "beforeStart" | "tooEarly" | "rpsLate";

/** Only what is surely wrong with the dates. An empty list doesn't mean that they are right. */
export function warnings(
  rule: ChangeRule,
  p: Counts & { first: string | null; today: string },
): ChangeWarning[] {
  if (!p.first) return [];
  if (p.starts && p.first < p.starts) return ["beforeStart"];
  const c = consultation(rule, p);
  const out: ChangeWarning[] = [];
  if (c?.earliest && p.first < c.earliest) out.push("tooEarly");
  if (c?.days && p.first >= p.today && plusDays(p.first, -c.days) < p.today) out.push("rpsLate");
  return out;
}
