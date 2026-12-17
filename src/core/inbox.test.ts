import { describe, expect, it } from "vitest";
import { inboxCount, waitingOnOthers, type WaitingRow } from "./inbox";

describe("inboxCount", () => {
  it("adds only the parts the person may see", () => {
    expect(inboxCount({ approvals: 3, actions: 2, unread: 4 })).toBe(9);
    // No approvals part at all (not an approver): it is left out, not counted as 0 or null.
    expect(inboxCount({ actions: 2, unread: 1 })).toBe(3);
    expect(inboxCount({})).toBe(0);
  });

  it("gives null, never a wrong 0, when a part could not be read", () => {
    expect(inboxCount({ approvals: null, actions: 2, unread: 1 })).toBeNull();
    expect(inboxCount({ actions: null, unread: 0 })).toBeNull();
    expect(inboxCount({ approvals: 0, actions: 0, unread: null })).toBeNull();
  });
});

describe("waitingOnOthers", () => {
  const me = { userId: "u-me", membershipId: "m-me" };
  const row = (r: Partial<WaitingRow>): WaitingRow => ({
    kind: "leave",
    id: "x",
    ownerId: "m-me",
    status: "pending",
    at: "2026-12-10T10:00:00Z",
    title: null,
    ...r,
  });

  it("lists only the person's own items", () => {
    const rows = [
      row({ id: "mine-leave" }),
      row({ id: "their-leave", ownerId: "m-other" }),
      row({ id: "mine-swap", kind: "swap", status: "offered" }),
      row({ id: "their-swap", kind: "swap", status: "offered", ownerId: "m-other" }),
      row({ id: "mine-issue", kind: "issue", status: "open", ownerId: "u-me" }),
      row({ id: "their-issue", kind: "issue", status: "open", ownerId: "u-other" }),
      row({ id: "mine-fault", kind: "fault", status: "assigned", ownerId: "u-me" }),
      row({ id: "unowned-fault", kind: "fault", status: "reported", ownerId: null }),
    ];
    expect(waitingOnOthers(rows, me).map((r) => r.id)).toEqual([
      "mine-leave",
      "mine-swap",
      "mine-issue",
      "mine-fault",
    ]);
  });

  it("matches requests and swaps by membership, issues and faults by user", () => {
    // A request owned by the person's user id (not their membership) is someone else's.
    expect(waitingOnOthers([row({ ownerId: "u-me" })], me)).toEqual([]);
    expect(waitingOnOthers([row({ kind: "issue", status: "open", ownerId: "m-me" })], me)).toEqual(
      [],
    );
  });

  it("keeps only items still waiting", () => {
    const rows = [
      row({ id: "a", status: "pending" }),
      row({ id: "b", status: "clarification_requested" }),
      row({ id: "c", status: "approved" }),
      row({ id: "d", kind: "availability", status: "pending" }),
      row({ id: "e", kind: "swap", status: "accepted" }),
      row({ id: "f", kind: "swap", status: "approved" }),
      row({ id: "g", kind: "issue", status: "in_progress", ownerId: "u-me" }),
      row({ id: "h", kind: "issue", status: "resolved", ownerId: "u-me" }),
      row({ id: "i", kind: "fault", status: "waiting", ownerId: "u-me" }),
      row({ id: "j", kind: "fault", status: "fixed", ownerId: "u-me" }),
    ];
    expect(
      waitingOnOthers(rows, me)
        .map((r) => r.id)
        .sort(),
    ).toEqual(["a", "b", "d", "e", "g", "i"]);
  });

  it("shows the newest first and nothing without a membership for requests", () => {
    const rows = [
      row({ id: "old", at: "2026-12-01T10:00:00Z" }),
      row({ id: "new", at: "2026-12-15T10:00:00Z" }),
    ];
    expect(waitingOnOthers(rows, me).map((r) => r.id)).toEqual(["new", "old"]);
    expect(waitingOnOthers(rows, { userId: "u-me", membershipId: null })).toEqual([]);
  });
});
