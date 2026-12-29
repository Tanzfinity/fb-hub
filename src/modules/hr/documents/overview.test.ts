import { describe, expect, it } from "vitest";
import { checkDue, documentState, needsAttention, type OverviewDocument } from "./overview";

const TODAY = "2026-12-29";
let n = 0;
const doc = (over: Partial<OverviewDocument>): OverviewDocument => ({
  id: `d${n++}`,
  kind: "right_to_work",
  uploaded_at: "2026-06-01T10:00:00Z",
  check_again_on: null,
  checked_on: null,
  ...over,
});

describe("checkDue", () => {
  it("is due from 28 days before the date, and stays due after it", () => {
    const at = (day: string) => {
      const d = doc({ check_again_on: day });
      return checkDue(d, [d], TODAY);
    };
    expect(at("2027-01-26")).toBe(true);
    expect(at("2027-01-27")).toBe(false);
    expect(at("2026-01-01")).toBe(true);
    const none = doc({});
    expect(checkDue(none, [none], TODAY)).toBe(false);
  });

  it("a later check replaces the earlier one", () => {
    const first = doc({ check_again_on: "2026-12-30", checked_on: "2026-01-05" });
    const again = doc({ checked_on: "2026-12-20", uploaded_at: "2026-12-20T09:00:00Z" });
    expect(checkDue(first, [first, again], TODAY)).toBe(false);
  });

  it("two documents of the same check do not hide each other's date", () => {
    const visa = doc({ check_again_on: "2026-12-30", checked_on: "2026-06-01" });
    const passport = doc({ checked_on: "2026-06-01", uploaded_at: "2026-06-01T11:00:00Z" });
    expect(checkDue(visa, [visa, passport], TODAY)).toBe(true);
  });

  it("another kind of document replaces nothing, and 'other' ones are each due on their own", () => {
    const visa = doc({ check_again_on: "2026-12-30", checked_on: "2026-06-01" });
    const contract = doc({ kind: "contract", uploaded_at: "2026-12-01T09:00:00Z" });
    expect(checkDue(visa, [visa, contract], TODAY)).toBe(true);
    const licence = doc({ kind: "other", check_again_on: "2026-12-30" });
    const later = doc({ kind: "other", uploaded_at: "2026-12-10T09:00:00Z" });
    expect(checkDue(licence, [licence, later], TODAY)).toBe(true);
  });
});

describe("documentState", () => {
  it("says what is missing", () => {
    expect(documentState([], TODAY)).toMatchObject({
      missing: ["right_to_work", "contract"],
      due: null,
      rightToWork: null,
      contract: null,
      others: 0,
    });
    expect(documentState([doc({ kind: "contract" })], TODAY).missing).toEqual(["right_to_work"]);
  });

  it("gives the latest of each kind and the earliest date due", () => {
    const old = doc({ checked_on: "2025-01-05", check_again_on: "2026-01-05" });
    const now = doc({
      checked_on: "2026-01-04",
      check_again_on: "2027-01-10",
      uploaded_at: "2026-01-04T10:00:00Z",
    });
    const other = doc({ kind: "other", check_again_on: "2027-01-02" });
    const state = documentState([now, old, other], TODAY);
    expect(state.rightToWork?.id).toBe(now.id);
    expect(state.due).toBe("2027-01-02");
    expect(state.others).toBe(1);
    expect(state.missing).toEqual(["contract"]);
  });

  it("needs attention when something is missing or due", () => {
    const both = [doc({}), doc({ kind: "contract" })];
    expect(needsAttention(documentState(both, TODAY))).toBe(false);
    expect(needsAttention(documentState([both[0]], TODAY))).toBe(true);
    expect(
      needsAttention(
        documentState([...both, doc({ kind: "other", check_again_on: TODAY })], TODAY),
      ),
    ).toBe(true);
  });
});
