import { describe, expect, it } from "vitest";
import type { Approvals } from "@/components/approvals/approvals";
import { oldestRequests } from "./oldest";

const empty: Approvals = {
  sops: [],
  handovers: [],
  issues: [],
  leave: [],
  claims: [],
  availability: [],
  swaps: [],
};

describe("oldestRequests", () => {
  it("lists the longest-waiting items first, three at most, each pointing at its section", () => {
    const rows = oldestRequests({
      ...empty,
      sops: [
        {
          versionId: "v1",
          documentId: "d1",
          title: "Opening",
          versionNo: 2,
          changeSummary: null,
          submittedBy: null,
          submittedAt: "2026-12-12T09:00:00Z",
        },
      ],
      handovers: [
        {
          id: "h1",
          shiftLabel: "Close",
          locationId: "l",
          authorId: "a",
          submittedAt: "2026-12-10T22:00:00Z",
        },
      ],
      issues: [
        {
          id: "i1",
          title: "Leak",
          severity: "high",
          locationId: "l",
          reportedAt: "2026-12-11T08:00:00Z",
        },
        {
          id: "i2",
          title: "Chip",
          severity: "low",
          locationId: "l",
          reportedAt: "2026-12-13T08:00:00Z",
        },
      ],
    });
    expect(rows.map((r) => [r.kind, r.id, r.since])).toEqual([
      ["handovers", "h1", "2026-12-10T22:00:00Z"],
      ["issues", "i1", "2026-12-11T08:00:00Z"],
      ["sops", "v1", "2026-12-12T09:00:00Z"],
    ]);
  });

  it("fills up with dated requests, soonest first, when fewer than three have a waiting time", () => {
    const rows = oldestRequests({
      ...empty,
      sops: [
        {
          versionId: "v1",
          documentId: "d1",
          title: "Opening",
          versionNo: 1,
          changeSummary: null,
          submittedBy: null,
          submittedAt: null,
        },
      ],
      leave: [
        {
          id: "l2",
          membershipId: "m",
          kind: "holiday",
          typeName: null,
          startsOn: "2026-12-20",
          endsOn: "2026-12-21",
          note: null,
        },
      ],
      claims: [
        {
          id: "c1",
          membershipId: "m",
          shiftId: "s",
          locationId: "l",
          startsAt: "2026-12-14T10:00:00Z",
          endsAt: "2026-12-14T18:00:00Z",
        },
      ],
    });
    // A procedure with no submission time has no honest place in the order, so it is left out.
    expect(rows.map((r) => [r.kind, r.id, r.since, r.starts])).toEqual([
      ["claims", "c1", null, "2026-12-14T10:00:00Z"],
      ["leave", "l2", null, "2026-12-20"],
    ]);
  });

  it("is empty when nothing waits", () => {
    expect(oldestRequests(empty)).toEqual([]);
  });
});
