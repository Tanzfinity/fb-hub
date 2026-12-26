import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ publicEnv: { siteUrl: "https://example.test" } }));
vi.mock("react", async (orig) => ({ ...(await orig<object>()), cache: (f: unknown) => f }));
const db = vi.hoisted(() => ({ away: {} as { data?: unknown; error?: unknown }, rpc: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    const own = { data: [{ membership_id: "own", leave_type_id: "lt" }], error: null };
    const q: Record<string, unknown> = { range: async () => own };
    for (const k of ["select", "eq", "lte", "gte", "order"]) q[k] = () => q;
    return { from: () => q, rpc: async (...a: unknown[]) => (db.rpc(...a), db.away) };
  },
}));
const { leaveOn } = await import("./day-reads");

const row = { weekday: null, start_time: null, end_time: null };
const day = "2027-01-06";

describe("who is away today", () => {
  beforeEach(() => {
    db.rpc.mockClear();
    db.away = {
      data: [
        { membership_id: "visitor", kind: "leave", starts_on: day, ends_on: day, ...row },
        { ...row, membership_id: "x", kind: "unavailable", starts_on: null, ends_on: null },
      ],
      error: null,
    };
  });

  it("includes people from another property, without the kind of leave", async () => {
    const { data, error } = await leaveOn("org", day, true);
    expect(error).toBeNull();
    expect(data).toEqual([
      { membership_id: "own", leave_type_id: "lt" },
      { membership_id: "visitor", leave_type_id: null, visitor: true },
    ]);
    expect(db.rpc).toHaveBeenCalledWith("rota_visitors_away", {
      p_org: "org",
      p_from: day,
      p_to: day,
    });
  });

  it("asks only for somebody who plans the rota", async () => {
    expect((await leaveOn("org", day, false)).data).toHaveLength(1);
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("passes on a failure", async () => {
    db.away = { data: null, error: { code: "57014" } };
    expect((await leaveOn("org", day, true)).error).toEqual({ code: "57014" });
  });
});
