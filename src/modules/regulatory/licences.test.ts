import { describe, expect, it } from "vitest";
import { licenceDue } from "./licences";

describe("licenceDue", () => {
  it("has nothing due when the licence has no dates", () => {
    expect(
      licenceDue({ expiresOn: null, nextDateOn: null, status: "active" }, "2026-12-11"),
    ).toBeNull();
  });
  it("counts the days to the next fee or renewal date", () => {
    expect(
      licenceDue({ expiresOn: null, nextDateOn: "2027-01-20", status: "active" }, "2026-12-11"),
    ).toEqual({ kind: "fee_or_renewal", on: "2027-01-20", daysLeft: 40 });
  });
  it("has nothing due for a surrendered licence, even with a past expiry", () => {
    expect(
      licenceDue(
        { expiresOn: "2026-01-01", nextDateOn: null, status: "surrendered" },
        "2026-12-11",
      ),
    ).toBeNull();
  });
  it("ignores a fee date that has passed instead of calling the licence expired", () => {
    expect(
      licenceDue({ expiresOn: null, nextDateOn: "2026-11-01", status: "active" }, "2026-12-11"),
    ).toBeNull();
  });
  it("picks the earlier of expiry and the next date", () => {
    expect(
      licenceDue(
        { expiresOn: "2027-01-01", nextDateOn: "2027-03-01", status: "active" },
        "2026-12-11",
      ),
    ).toEqual({ kind: "expiry", on: "2027-01-01", daysLeft: 21 });
  });
  it("reports a passed expiry date with negative days", () => {
    expect(
      licenceDue({ expiresOn: "2026-12-01", nextDateOn: null, status: "active" }, "2026-12-11"),
    ).toEqual({ kind: "expiry", on: "2026-12-01", daysLeft: -10 });
  });
});
