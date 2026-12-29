/**
 * Sharing tips while somebody types. `private.tip_split()` in the database works out the same and is what counts;
 * the figures in tips.test.ts are the ones of pay_tips_test.sql. Pure.
 */
export type TipsWay = "hours" | "equal" | "points";
export type TipPerson = { minutes: number; points: number };

/** What a person counts for. No time worked, or a position with 0 points: no share. */
export function tipWeight(p: TipPerson, way: TipsWay): bigint {
  if (!p.minutes || !p.points) return BigInt(0);
  return way === "equal"
    ? BigInt(1)
    : BigInt(p.minutes) * (way === "points" ? BigInt(p.points) : BigInt(1));
}

/**
 * Whole pennies for everybody. Each share is rounded down; the pennies that are left go one each to those who lost most
 * by it, and in the order of the list when two lost the same. `left` is 0 unless nobody can have a share.
 */
export function shareTips(
  total: bigint,
  people: readonly TipPerson[],
  way: TipsWay,
): { shares: bigint[]; left: bigint } {
  const weights = people.map((p) => tipWeight(p, way));
  const all = weights.reduce((a, b) => a + b, BigInt(0));
  if (!all) return { shares: people.map(() => BigInt(0)), left: total };
  const shares = weights.map((w) => (total * w) / all);
  const left = total - shares.reduce((a, b) => a + b, BigInt(0));
  weights
    .map((w, i) => ({ i, rest: (total * w) % all }))
    .sort((a, b) => (a.rest === b.rest ? a.i - b.i : a.rest > b.rest ? -1 : 1))
    .slice(0, Number(left))
    .forEach(({ i }) => (shares[i] = (shares[i] ?? BigInt(0)) + BigInt(1)));
  return { shares, left: BigInt(0) };
}

/** "12.50", "£1,234" or "0" in pence; null when it isn't an amount. */
export function penceOf(text: string): number | null {
  const clean = text.replace(/[£,\s]/g, "");
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(clean)) return null;
  const [whole = "0", part = ""] = clean.split(".");
  return Number(whole) * 100 + Number(part.padEnd(2, "0"));
}

/** 1250 → "12.50", for a box to type in. */
export const poundsText = (pence: number) => (pence / 100).toFixed(2);

export type TroncPerson = { membership_id: string; person: string; payroll_id: string | null };
/**
 * The operator's list: a payroll number or a name, then an amount, one person a line. Only a match with exactly one
 * person counts; everything else is given back for somebody to look at.
 */
export function readTroncList(
  rows: readonly (readonly string[])[],
  people: readonly TroncPerson[],
) {
  const same = (a: string | null, b: string) =>
    !!a && a.trim().toLocaleLowerCase("en-GB") === b.trim().toLocaleLowerCase("en-GB");
  const found = new Map<string, number>();
  const unknown: string[] = [];
  rows.forEach((cells, line) => {
    const words = cells.map((c) => c.trim()).filter(Boolean);
    if (!words.length) return;
    const sums = words.map(penceOf);
    const at = sums.findLastIndex((x, i) => x !== null && i > 0);
    const amount = sums[at] ?? null;
    if (amount === null) {
      // the first line may be headings
      if (line > 0) unknown.push(words.join(" "));
      return;
    }
    // An amount can look like somebody else's payroll number.
    const who = words.filter((_, i) => i !== at);
    const byNumber = people.filter((p) => who.some((w) => same(p.payroll_id, w)));
    const hits = byNumber.length
      ? byNumber
      : people.filter((p) => who.some((w) => same(p.person, w)));
    const hit = hits[0];
    // Their own number stands where the amount should be, and there is another figure.
    const unclear =
      !!hit && same(hit.payroll_id, words[at]!) && sums.some((x, i) => x !== null && i !== at);
    if (hits.length !== 1 || !hit || unclear || found.has(hit.membership_id))
      unknown.push(words.join(" "));
    else found.set(hit.membership_id, amount);
  });
  return { found, unknown };
}

/** "2026-11-01" → "November 2026". */
export const monthName = (day: string) =>
  new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${day.slice(0, 7)}-01T00:00:00Z`),
  );

/** This month ("2026-12") and the ones before it, newest first. A tips record is for months that are over: `.slice(1)`. */
export function lastMonths(today: string, count: number, notBefore = ""): string[] {
  const [y = 0, m = 1] = today.split("-").map(Number);
  return Array.from({ length: count }, (_, i) =>
    new Date(Date.UTC(y, m - 1 - i, 1)).toISOString().slice(0, 7),
  ).filter((x) => x >= notBefore.slice(0, 7));
}

export type TipShare = {
  id: string;
  membership_id: string | null;
  person: string;
  agency: boolean;
  position_id: string | null;
  minutes: number | null;
  typed: boolean;
  proposed_pence: number | null;
  pence: number;
};
export type TipWorked = {
  membership_id: string;
  person: string;
  agency: boolean;
  position: string | null;
  minutes: number;
  points: number;
  waiting: number;
};
export type TipPeriod = {
  id: string;
  location_id: string | null;
  place: string;
  month: string;
  part: number;
  pence: number;
  shared_by: "we" | "tronc";
  operator: string | null;
  way: TipsWay | null;
  paid_how: "payroll" | "other";
  state: "open" | "confirmed";
  version: number;
  reason: string | null;
  pay_by: string;
  other_paid_on: string | null;
  other_pence: number;
  confirmed_at: string | null;
  confirmed_by: string | null;
  over: boolean;
  in_file: boolean;
  hours_changed: boolean;
  shares: TipShare[];
  basis?: string;
  worked?: TipWorked[];
  others?: {
    membership_id: string;
    person: string;
    agency: boolean;
    payroll_id: string | null;
    /** Of the person's position; null with an independent tronc. */
    points: number | null;
  }[];
};
export type TipMonth = {
  id: string;
  location_id: string | null;
  place: string;
  month: string;
  part: number;
  pence: number;
  state: "open" | "confirmed";
  shared_by: "we" | "tronc";
  pay_by: string;
  people: number;
  other_pence: number;
  other_paid_on: string | null;
  payroll_left_pence: number;
};
export type TipPolicy = {
  id: string;
  title: string;
  document_id: string | null;
  consulted_from: string;
  consulted_to: string;
  summary: string;
  starts_on: string;
  review_by: string;
} | null;
export type TipsPage = {
  tips_by: "we" | "tronc" | null;
  tips_way: TipsWay | null;
  can_edit_rules: boolean;
  places: { id: string; name: string }[];
  periods: TipMonth[];
  closes: { location_id: string; month: string; pence: number }[];
  positions: { id: string; name: string; points: number }[];
  policy: TipPolicy;
  /** Whoever ever had a share, people who left too. */
  sharers: { membership_id: string; name: string }[];
  requests: {
    id: string;
    membership_id: string;
    name: string;
    from: string;
    to: string;
    asked_on: string;
    due_on: string;
    answered_at: string | null;
  }[];
};

export type TipState = "open" | "ready" | "file" | "other" | "part" | "paid" | "late";
/** One word about a month: what still has to happen with it. */
export function tipState(m: TipMonth, today: string): TipState {
  const other = m.other_pence > 0 && !m.other_paid_on;
  const waits = m.state === "open" || m.payroll_left_pence > 0 || other;
  if (waits && m.pay_by < today) return "late";
  if (m.state === "open") return "open";
  if (m.payroll_left_pence > 0) return "ready";
  if (other) return "other";
  return m.other_pence >= m.pence ? "paid" : "file";
}

/** What has to be paid first: the earliest day, its months, and their sum. */
export function nextTips(periods: readonly TipMonth[], today: string) {
  const open = periods.filter((p) => !["file", "paid"].includes(tipState(p, today)));
  const first = open.map((p) => p.pay_by).sort()[0];
  if (!first) return null;
  const due = open.filter((p) => p.pay_by === first);
  return { payBy: first, month: due[0]!.month, pence: due.reduce((a, p) => a + p.pence, 0) };
}

export type TipRecordLine = {
  month: string;
  place: string;
  total_pence: number;
  own_pence: number;
};
export type MyTips = {
  on: boolean;
  months: {
    month: string;
    part: number;
    place: string;
    total_pence: number;
    own_pence: number;
    minutes: number | null;
    shared_by: "we" | "tronc";
    way: TipsWay | null;
    pay_by: string;
    to_agency: boolean;
    paid_on: string | null;
    in_file: boolean;
  }[];
  policy: TipPolicy;
  requests: {
    id: string;
    from: string;
    to: string;
    asked_on: string;
    due_on: string;
    answered_at: string | null;
    record: TipRecordLine[] | null;
  }[];
  ask_from: string | null;
  first_month: string;
};
