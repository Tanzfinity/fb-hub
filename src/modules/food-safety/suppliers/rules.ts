import { addDays } from "@/core/time";
import type { SupplierStatus } from "@/core/events/types";

export type { SupplierStatus };

/** Days ahead that a review or a document expiry counts as due (as the Action Centre). */
export const DUE_WITHIN_DAYS = 30;
/** Share of rejected deliveries (90 days) shown in red. */
export const REJECTION_RED_PERCENT = 20;

/**
 * What needs attention for a supplier, and whether a delivery from it needs a reason (the
 * same rule as the database trigger fs_delivery_supplier_check: approved or conditional with
 * no expired document needs none). Dates are YYYY-MM-DD; a document expiring today has not
 * expired yet.
 */
export function supplierAttention(
  s: {
    status: SupplierStatus;
    review_due_on: string | null;
    docs: { expires_on: string | null }[];
  },
  today: string,
): {
  reviewDue: boolean;
  reviewOverdue: boolean;
  expired: number;
  expiring: number;
  needsReason: boolean;
} {
  const horizon = addDays(today, DUE_WITHIN_DAYS);
  const dated = s.docs.map((d) => d.expires_on).filter((d): d is string => d !== null);
  const expired = dated.filter((d) => d < today).length;
  const expiring = dated.filter((d) => d >= today && d <= horizon).length;
  const approved = s.status === "approved" || s.status === "conditional";
  return {
    reviewDue: s.review_due_on !== null && s.review_due_on <= horizon,
    reviewOverdue: s.review_due_on !== null && s.review_due_on < today,
    expired,
    expiring,
    needsReason: !approved || expired > 0,
  };
}

/** Rejected deliveries as a whole percentage of all deliveries, and whether it shows red. */
export function rejectionRate(
  total: number,
  rejected: number,
): { percent: number | null; red: boolean } {
  if (total <= 0) return { percent: null, red: false };
  const percent = Math.round((rejected / total) * 100);
  return { percent, red: percent >= REJECTION_RED_PERCENT };
}

/**
 * Whether a delivery check from this supplier needs a reason (the database trigger
 * fs_delivery_supplier_check applies the same rule). No supplier picked: no reason needed.
 */
export function deliveryNeedsReason(
  status: SupplierStatus | null,
  docs: { expires_on: string | null }[],
  today: string,
): boolean {
  if (status === null) return false;
  return supplierAttention({ status, review_due_on: null, docs }, today).needsReason;
}

/** A date in a decision that cannot be right: a check not made yet, or a review already late. */
export function supplierDatesProblem(
  d: { ratingCheckedOn: string | null; reviewDueOn: string | null },
  today: string,
): "ratingFuture" | "reviewPast" | null {
  if (d.ratingCheckedOn && d.ratingCheckedOn > today) return "ratingFuture";
  if (d.reviewDueOn && d.reviewDueOn < today) return "reviewPast";
  return null;
}
