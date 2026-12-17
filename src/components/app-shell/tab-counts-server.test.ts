import { beforeEach, describe, expect, it, vi } from "vitest";

const getActionItems = vi.fn();
const countApprovals = vi.fn();
const regulatoryBadgeCount = vi.fn();
const perms = { approve: true, regulatory: true };

vi.mock("server-only", () => ({}));
vi.mock("@/core/tenancy", () => ({
  getWorkspace: async () => ({
    organisation: { id: "org-1", slug: "x" },
    membershipId: "m1",
    unreadCount: 5,
  }),
}));
vi.mock("@/components/action-centre/action-list", () => ({
  getActionItems: (...a: unknown[]) => getActionItems(...a),
}));
vi.mock("@/components/approvals/approvals", () => ({
  canApprove: () => perms.approve,
  countApprovals: (...a: unknown[]) => countApprovals(...a),
}));
vi.mock("@/core/regulatory-badge", () => ({
  showsRegulatory: () => perms.regulatory,
  regulatoryBadgeCount: (...a: unknown[]) => regulatoryBadgeCount(...a),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));

const { computeTabCounts } = await import("./tab-counts-server");

beforeEach(() => {
  vi.clearAllMocks();
  perms.approve = true;
  perms.regulatory = true;
  getActionItems.mockResolvedValue([]);
  countApprovals.mockResolvedValue(4);
  regulatoryBadgeCount.mockResolvedValue(2);
});

describe("computeTabCounts badges (17/12/2026)", () => {
  it("returns the badges asked for, without reading the Action Centre when no tab is asked", async () => {
    const r = await computeTabCounts("x", [], ["approvals", "regulatory"]);
    expect(r).toEqual({ counts: {}, late: [], badges: { approvals: 4, regulatory: 2 } });
    expect(getActionItems).not.toHaveBeenCalled();
  });

  it("leaves out a badge the person may not see, even when asked", async () => {
    perms.approve = false;
    perms.regulatory = false;
    const r = await computeTabCounts("x", [], ["approvals", "regulatory"]);
    expect(r).toEqual({ counts: {}, late: [], badges: {} });
    expect(countApprovals).not.toHaveBeenCalled();
    expect(regulatoryBadgeCount).not.toHaveBeenCalled();
  });

  it("gives null for a badge that cannot be read, so it shows nothing", async () => {
    countApprovals.mockRejectedValue(new Error("timeout"));
    regulatoryBadgeCount.mockResolvedValue(null);
    const r = await computeTabCounts("x", [], ["approvals", "regulatory"]);
    expect(r).toEqual({ counts: {}, late: [], badges: { approvals: null, regulatory: null } });
  });

  it("rejects an unknown badge name", async () => {
    expect(await computeTabCounts("x", [], ["payroll"])).toBe("invalid");
  });

  it("reads no badge when none is asked", async () => {
    const r = await computeTabCounts("x", ["/app/x/rota"], []);
    expect(r).toEqual({ counts: {}, late: [] });
    expect(countApprovals).not.toHaveBeenCalled();
    expect(getActionItems).toHaveBeenCalledTimes(1);
  });
});

describe("computeTabCounts My work badge (Phase A4)", () => {
  it("adds approvals and unread notifications, without reading the Action Centre", async () => {
    const r = await computeTabCounts("x", [], ["inbox"]);
    expect(r).toEqual({ counts: {}, late: [], badges: { inbox: 4 + 5 } });
    // The Action Centre is heavy on the small database: My work shows it on the page instead.
    expect(getActionItems).not.toHaveBeenCalled();
  });

  it("leaves approvals out for someone who cannot approve", async () => {
    perms.approve = false;
    const r = await computeTabCounts("x", [], ["inbox"]);
    expect(r).toEqual({ counts: {}, late: [], badges: { inbox: 5 } });
    expect(countApprovals).not.toHaveBeenCalled();
  });

  it("gives null when the approvals count cannot be read", async () => {
    countApprovals.mockRejectedValue(new Error("timeout"));
    expect(await computeTabCounts("x", [], ["inbox"])).toEqual({
      counts: {},
      late: [],
      badges: { inbox: null },
    });
  });
});
