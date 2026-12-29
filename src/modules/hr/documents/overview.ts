import { addDays } from "@/core/time";
import type { StaffDocKind } from "./constants";

/** Days before a "check again" date when it is shown as due (matches the reminder in the database). */
export const DUE_DAYS = 28;

export type OverviewDocument = {
  id: string;
  kind: StaffDocKind;
  uploaded_at: string;
  check_again_on: string | null;
  checked_on: string | null;
};

/** The day the document stands for: the check, or the day it was added where no check is recorded. */
const dayOf = (d: OverviewDocument) => d.checked_on ?? d.uploaded_at.slice(0, 10);

/**
 * Whether a document's "check again" date is close or past. A later check or contract replaces an
 * earlier one; two documents of the same day belong together, so neither hides the other's date.
 */
export function checkDue(d: OverviewDocument, all: readonly OverviewDocument[], today: string) {
  if (!d.check_again_on || d.check_again_on > addDays(today, DUE_DAYS)) return false;
  if (d.kind === "other") return true;
  return !all.some((x) => x.kind === d.kind && dayOf(x) > dayOf(d));
}

export type DocumentState = {
  missing: ("right_to_work" | "contract")[];
  /** The earliest date that is due, if any. */
  due: string | null;
  rightToWork: OverviewDocument | null;
  contract: OverviewDocument | null;
  others: number;
};

/** What one person has, what is missing and what is due. It says nothing about whether they may work. */
export function documentState(docs: readonly OverviewDocument[], today: string): DocumentState {
  const latest = (kind: StaffDocKind) =>
    docs
      .filter((d) => d.kind === kind)
      .sort(
        (a, b) => dayOf(b).localeCompare(dayOf(a)) || b.uploaded_at.localeCompare(a.uploaded_at),
      )
      .at(0) ?? null;
  const rightToWork = latest("right_to_work");
  const contract = latest("contract");
  return {
    missing: [
      ...(rightToWork ? [] : (["right_to_work"] as const)),
      ...(contract ? [] : (["contract"] as const)),
    ],
    due:
      docs
        .filter((d) => checkDue(d, docs, today))
        .map((d) => d.check_again_on!)
        .sort()
        .at(0) ?? null,
    rightToWork,
    contract,
    others: docs.filter((d) => d.kind === "other").length,
  };
}

export const needsAttention = (s: DocumentState) => s.missing.length > 0 || s.due !== null;
