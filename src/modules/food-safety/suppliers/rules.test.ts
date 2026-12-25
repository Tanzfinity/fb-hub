import { describe, expect, it } from "vitest";
import { addDays } from "@/core/time";
import { rejectionRate, supplierAttention, supplierDatesProblem } from "./rules";

const TODAY = "2026-12-10";
const due = (days: number) => addDays(TODAY, days);

describe("supplierAttention", () => {
  it("approved, review in 40 days: nothing to flag, deliveries need no reason", () => {
    expect(
      supplierAttention({ status: "approved", review_due_on: due(40), docs: [] }, TODAY),
    ).toEqual({
      reviewDue: false,
      reviewOverdue: false,
      expired: 0,
      expiring: 0,
      needsReason: false,
    });
  });

  it("approved, review in 10 days: review due", () => {
    const a = supplierAttention({ status: "approved", review_due_on: due(10), docs: [] }, TODAY);
    expect(a).toMatchObject({ reviewDue: true, reviewOverdue: false, needsReason: false });
  });

  it("review was due yesterday: overdue", () => {
    const a = supplierAttention({ status: "approved", review_due_on: due(-1), docs: [] }, TODAY);
    expect(a).toMatchObject({ reviewDue: true, reviewOverdue: true });
  });

  it("approved with an expired document: counted, and deliveries need a reason", () => {
    const a = supplierAttention(
      {
        status: "approved",
        review_due_on: due(100),
        docs: [{ expires_on: due(-3) }, { expires_on: due(20) }, { expires_on: null }],
      },
      TODAY,
    );
    expect(a).toMatchObject({ expired: 1, expiring: 1, needsReason: true });
  });

  it("a document expiring today has not expired yet", () => {
    const a = supplierAttention(
      { status: "approved", review_due_on: due(100), docs: [{ expires_on: TODAY }] },
      TODAY,
    );
    expect(a).toMatchObject({ expired: 0, expiring: 1, needsReason: false });
  });

  it("not assessed or suspended: deliveries need a reason", () => {
    for (const status of ["not_assessed", "suspended"] as const) {
      expect(
        supplierAttention({ status, review_due_on: null, docs: [] }, TODAY).needsReason,
        status,
      ).toBe(true);
    }
  });

  it("conditional: no reason needed", () => {
    expect(
      supplierAttention({ status: "conditional", review_due_on: due(200), docs: [] }, TODAY)
        .needsReason,
    ).toBe(false);
  });
});

describe("rejectionRate", () => {
  it("is the share of rejected deliveries, flagged red at 20 % or more", () => {
    expect(rejectionRate(0, 0)).toEqual({ percent: null, red: false });
    expect(rejectionRate(10, 1)).toEqual({ percent: 10, red: false });
    expect(rejectionRate(5, 1)).toEqual({ percent: 20, red: true });
    expect(rejectionRate(3, 1)).toEqual({ percent: 33, red: true });
  });
});

describe("supplierDatesProblem", () => {
  const today = "2026-12-10";
  it("refuses a rating check in the future and a review that is already past", () => {
    expect(supplierDatesProblem({ ratingCheckedOn: "2026-12-11", reviewDueOn: null }, today)).toBe(
      "ratingFuture",
    );
    expect(supplierDatesProblem({ ratingCheckedOn: null, reviewDueOn: "2026-12-09" }, today)).toBe(
      "reviewPast",
    );
  });
  it("accepts today and empty dates", () => {
    expect(supplierDatesProblem({ ratingCheckedOn: today, reviewDueOn: today }, today)).toBeNull();
    expect(supplierDatesProblem({ ratingCheckedOn: null, reviewDueOn: null }, today)).toBeNull();
  });
});
