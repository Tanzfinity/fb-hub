import { beforeEach, describe, expect, it, vi } from "vitest";

const regulatoryBadgeCount = vi.fn();
const getWorkspace = vi.fn();
let sees = true;

vi.mock("server-only", () => ({}));
vi.mock("@/core/tenancy", () => ({ getWorkspace: (...a: unknown[]) => getWorkspace(...a) }));
vi.mock("@/core/regulatory-badge", () => ({
  showsRegulatory: () => sees,
  regulatoryBadgeCount: (...a: unknown[]) => regulatoryBadgeCount(...a),
}));

const { computeShellBadges } = await import("./tab-counts-server");
const EMPTY = { counts: {}, late: [] };

beforeEach(() => {
  vi.clearAllMocks();
  sees = true;
  getWorkspace.mockResolvedValue({ organisation: { id: "org-1", slug: "x" } });
  regulatoryBadgeCount.mockResolvedValue(2);
});

describe("the Regulatory badge", () => {
  it("is given to those who may see it, and null when it cannot be read", async () => {
    expect(await computeShellBadges("x", ["regulatory"])).toEqual({
      ...EMPTY,
      badges: { regulatory: 2 },
    });
    regulatoryBadgeCount.mockRejectedValue(new Error("timeout"));
    expect(await computeShellBadges("x", ["regulatory"])).toEqual({
      ...EMPTY,
      badges: { regulatory: null },
    });
  });

  it("is left out for someone who may not see it, even when asked", async () => {
    sees = false;
    expect(await computeShellBadges("x", ["regulatory"])).toEqual({ ...EMPTY, badges: {} });
    expect(regulatoryBadgeCount).not.toHaveBeenCalled();
  });

  it("answers pages opened before 24/12/2026 with no numbers, reading nothing", async () => {
    expect(await computeShellBadges("x", ["inbox", "approvals"])).toEqual({ ...EMPTY, badges: {} });
    expect(await computeShellBadges("x", [])).toEqual({ ...EMPTY, badges: {} });
    expect(getWorkspace).not.toHaveBeenCalled();
  });

  it("rejects a bad request", async () => {
    expect(await computeShellBadges("", ["regulatory"])).toBe("invalid");
  });
});
