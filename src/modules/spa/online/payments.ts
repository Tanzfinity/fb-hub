/** What staff see about the card behind an online booking. Pure: used by the booking page and tests. */
import type { Database } from "@/lib/supabase/database.types";

/** Only these may be read: Stripe's own ids are kept from every signed-in user. */
export const PAYMENT_COLUMNS =
  "id, kind, amount_pence, state, reason, failure_code, terms_text, terms_amount_pence, agreed_at, released_at, card_brand, card_last4, card_exp_month, card_exp_year, created_at" as const;

export type SpaPayment = Pick<
  Database["public"]["Tables"]["spa_payments"]["Row"],
  | "id"
  | "kind"
  | "amount_pence"
  | "state"
  | "reason"
  | "failure_code"
  | "terms_text"
  | "terms_amount_pence"
  | "agreed_at"
  | "released_at"
  | "card_brand"
  | "card_last4"
  | "card_exp_month"
  | "card_exp_year"
  | "created_at"
>;

/** Why Stripe refused, in the words of `spa.payments.failures`. */
const FAILURES: Record<string, string> = {
  insufficient_funds: "funds",
  expired_card: "expired",
  expired_or_canceled_card: "expired",
  authentication_required: "authentication",
  charge_already_refunded: "alreadyRefunded",
  not_confirmed: "notConfirmed",
};
const CARD_REFUSED =
  /^(card_declined|generic_decline|do_not_honor|lost_card|stolen_card|.*_not_allowed|fraudulent)$/;
export const failureWord = (code: string | null) =>
  FAILURES[code ?? ""] ?? (CARD_REFUSED.test(code ?? "") ? "declined" : "other");

/** What was agreed, and what may still be charged or given back. The database checks all of it again. */
export function paymentView(
  rows: readonly SpaPayment[],
  bookingStatus: string,
  visitStarted = true,
) {
  const agreed = rows.find((r) => r.kind !== "fee" && r.kind !== "refund") ?? null;
  const moves = rows.filter((r) => r.kind === "fee" || r.kind === "refund");
  const paid = rows.find((r) => r.kind !== "refund" && r.state === "paid");
  // with no answer from Stripe the money may have moved, so it counts as moved
  const counts = moves.filter((r) => r.state !== "failed" || r.failure_code === "not_confirmed");
  const refunded = counts
    .filter((r) => r.kind === "refund")
    .reduce((sum, r) => sum + r.amount_pence, 0);
  const feeDone = counts.some((r) => r.kind === "fee");
  const canCharge =
    agreed?.kind === "guarantee" &&
    agreed.state === "saved" &&
    agreed.card_last4 !== null &&
    !agreed.released_at &&
    (bookingStatus === "cancelled" || (bookingStatus === "no_show" && visitStarted)) &&
    !feeDone;
  return {
    agreed,
    moves,
    /** The most a manager may charge now; 0 when no fee is allowed. */
    feePence: canCharge ? (agreed.terms_amount_pence ?? 0) : 0,
    /** The most a manager may give back now. */
    refundPence: paid ? paid.amount_pence - refunded : 0,
  };
}
