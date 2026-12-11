import { describe, expect, it } from "vitest";
import { badgeFor, isUnverified } from "./status";

const now = new Date("2026-12-11T12:00:00Z");
const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString();

describe("badgeFor", () => {
  it("shows Under review while awaiting verification", () => {
    expect(
      badgeFor(
        {
          status: "awaiting_verification",
          firstSeenAt: daysAgo(1),
          latestVersionAt: daysAgo(1),
          versionCount: 1,
        },
        now,
      ),
    ).toBe("under_review");
  });
  it("shows New for a first version under 14 days old", () => {
    expect(
      badgeFor(
        {
          status: "verified",
          firstSeenAt: daysAgo(3),
          latestVersionAt: daysAgo(3),
          versionCount: 1,
        },
        now,
      ),
    ).toBe("new");
  });
  it("shows Verified once the latest change is older than 14 days", () => {
    expect(
      badgeFor(
        {
          status: "verified",
          firstSeenAt: daysAgo(200),
          latestVersionAt: daysAgo(20),
          versionCount: 2,
        },
        now,
      ),
    ).toBe("verified");
  });
  it("shows Updated for a later version under 14 days old", () => {
    expect(
      badgeFor(
        {
          status: "verified",
          firstSeenAt: daysAgo(200),
          latestVersionAt: daysAgo(2),
          versionCount: 2,
        },
        now,
      ),
    ).toBe("updated");
  });
  it("shows nothing for an old unverified item", () => {
    expect(
      badgeFor(
        {
          status: "retrieved",
          firstSeenAt: daysAgo(40),
          latestVersionAt: daysAgo(40),
          versionCount: 1,
        },
        now,
      ),
    ).toBeNull();
  });
});

describe("isUnverified", () => {
  it("treats everything before verification as unverified", () => {
    expect(isUnverified("analysed")).toBe(true);
    expect(isUnverified("verified")).toBe(false);
    expect(isUnverified("superseded")).toBe(false);
  });
});

describe("not relevant items (rejected in the Console)", () => {
  it("are never shown as verified", () => {
    expect(isUnverified("not_relevant")).toBe(true);
  });
  it("get no New or Updated badge", () => {
    expect(
      badgeFor(
        {
          status: "not_relevant",
          firstSeenAt: daysAgo(1),
          latestVersionAt: daysAgo(1),
          versionCount: 1,
        },
        now,
      ),
    ).toBeNull();
  });
});
