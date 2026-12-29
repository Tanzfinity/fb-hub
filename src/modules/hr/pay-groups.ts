/** What a page of bonuses and pay changes says, from the list of pay_requests(). Pure. */

/** The checks of public.pay_rate_minimum, named as in payroll_checks. */
export type PayWarning = "below_minimum" | "min_wage_no_dob" | "apprentice_year";

export type PayRequest = {
  id: string;
  membership_id: string;
  name: string;
  kind: "bonus" | "rate";
  pay_type: "hourly" | "salary" | null;
  pence: number;
  from: string;
  reason: string;
  state: "waiting" | "sent_back" | "approved" | "refused" | "withdrawn";
  version: number;
  asked_at: string;
  decided_at: string | null;
  asked_by: string | null;
  decided_by: string | null;
  about_me: boolean;
  asked_by_me: boolean;
  can_change: boolean;
  can_decide: boolean;
  note: string | null;
  in_file: boolean;
  file_to: string | null;
  now: { pence: number; pay_type: "hourly" | "salary" } | null;
  band: "below" | "inside" | "above" | null;
  minimum: { check: PayWarning; minimum_pence: number } | null;
  /** Nobody may decide it: people who could be given the permission. */
  nobody: string[] | null;
};

export const sumPence = (list: readonly { pence: number }[]) =>
  list.reduce((a, r) => a + r.pence, 0);

/** Still open, and of those the ones that the reader may agree to, asked for, and the sums of both. */
export function openRequests(list: readonly PayRequest[], kind: PayRequest["kind"]) {
  const open = list.filter(
    (r) => r.kind === kind && (r.state === "waiting" || r.state === "sent_back"),
  );
  const mine = open.filter((r) => r.can_decide);
  return {
    open,
    total: sumPence(open),
    canDecide: mine,
    canDecideTotal: sumPence(mine),
    yours: open.filter((r) => r.asked_by_me).length,
  };
}
