import { describe, expect, it } from "vitest";
import { certificateStatus, currentCertificates } from "./certificates";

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
