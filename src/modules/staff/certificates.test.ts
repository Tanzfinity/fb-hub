import { describe, expect, it } from "vitest";
import {
  assignedQualificationStatus,
  certificateStatus,
  currentCertificates,
  sortAssignedQualifications,
  certificateDatesProblem,
} from "./certificates";

describe("certificateStatus", () => {
  const today = "2026-12-01";
  it("handles no expiry, expired, expiring and valid", () => {
    expect(certificateStatus(null, today)).toBe("no_expiry");
    expect(certificateStatus("2026-11-30", today)).toBe("expired");
    expect(certificateStatus("2026-12-01", today)).toBe("expiring");
    expect(certificateStatus("2026-12-31", today)).toBe("expiring");
    expect(certificateStatus("2027-01-01", today)).toBe("valid");
  });
});

describe("currentCertificates", () => {
  it("keeps the latest certificate per name, treating no expiry as latest", () => {
    const result = currentCertificates([
      { name: "Food Hygiene", expires_on: "2025-01-01" },
      { name: "Food Hygiene", expires_on: "2027-01-01" },
      { name: "First Aid", expires_on: "2027-06-01" },
      { name: "First Aid", expires_on: null },
      { name: "First Aid", expires_on: "2028-01-01" },
    ]);
    expect(result).toEqual([
      { name: "Food Hygiene", expires_on: "2027-01-01" },
      { name: "First Aid", expires_on: null },
    ]);
  });
});

describe("assignedQualificationStatus", () => {
  const today = "2026-12-22";
  it("is done once a certificate is linked, whatever the date", () => {
    expect(assignedQualificationStatus({ certificate_id: "c", due_on: "2026-01-01" }, today)).toBe(
      "done",
    );
  });
  it("is overdue only after the complete-by date", () => {
    expect(assignedQualificationStatus({ certificate_id: null, due_on: "2026-12-21" }, today)).toBe(
      "overdue",
    );
    expect(assignedQualificationStatus({ certificate_id: null, due_on: "2026-12-22" }, today)).toBe(
      "to_do",
    );
    expect(assignedQualificationStatus({ certificate_id: null, due_on: null }, today)).toBe(
      "to_do",
    );
  });
});

describe("sortAssignedQualifications", () => {
  it("puts overdue first, then to do by date (no date last), then done", () => {
    const today = "2026-12-22";
    const sorted = sortAssignedQualifications(
      [
        { name: "Done", certificate_id: "c", due_on: "2026-01-01" },
        { name: "No date", certificate_id: null, due_on: null },
        { name: "Later", certificate_id: null, due_on: "2027-02-01" },
        { name: "Overdue", certificate_id: null, due_on: "2026-12-01" },
        { name: "Soon", certificate_id: null, due_on: "2027-01-01" },
      ],
      today,
    );
    expect(sorted.map((q) => q.name)).toEqual(["Overdue", "Soon", "Later", "No date", "Done"]);
  });
});

describe("certificateDatesProblem", () => {
  it("refuses a certificate issued on a day still to come, or that ends before it starts", () => {
    const today = "2026-12-22";
    expect(certificateDatesProblem("2030-12-01", "2031-01-01", today)).toBe("certificateFuture");
    expect(certificateDatesProblem("2026-12-01", "2025-01-01", today)).toBe("certificateDates");
    expect(certificateDatesProblem(today, "", today)).toBeNull();
    expect(certificateDatesProblem("", "2027-01-01", today)).toBeNull();
  });
});
