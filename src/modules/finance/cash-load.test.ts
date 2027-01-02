import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Workspace } from "@/core/tenancy";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc }) }));
const { loadCashFlow } = await import("./cash-load");

const ws = { organisation: { id: "org-1", timezone: "Europe/London" } } as Workspace;
const answer = (error: { code: string; message: string } | null, data: unknown = null) =>
  rpc.mockResolvedValue({ data, error });

/** The Finance overview shows everything else when the cash flow is not there yet. */
describe("loadCashFlow", () => {
  beforeEach(() => rpc.mockReset());

  it.each(["55P03", "57014"])("is empty while the months are worked out (%s)", async (code) => {
    answer({ code, message: "not yet" });
    expect(await loadCashFlow(ws, null)).toBeNull();
  });
  it("works out too many months one after another, and asks again", async () => {
    vi.setSystemTime("2027-01-02T12:00:00Z");
    let late = true;
    rpc.mockImplementation(async (fn: string, p: { p_month?: string }) => {
      if (fn === "fin_refresh") {
        if (p.p_month === "2027-01-01") late = false;
        return { data: "worked_out", error: null };
      }
      return late
        ? { data: null, error: { code: "57014", message: "" } }
        : { data: { moves: [] }, error: null };
    });
    expect(await loadCashFlow(ws, null)).toEqual({ moves: [] });
    expect(rpc.mock.calls.map(([fn, p]) => [fn, p.p_location, p.p_month])).toEqual([
      ["fin_cash_flow", undefined, undefined],
      ...["2026-09-01", "2026-10-01", "2026-11-01", "2026-12-01", "2027-01-01"].map((m) => [
        "fin_refresh",
        null,
        m,
      ]),
      ["fin_cash_flow", undefined, undefined],
    ]);
    vi.useRealTimers();
  });
  it("still fails for anything else", async () => {
    answer({ code: "42501", message: "no" });
    await expect(loadCashFlow(ws, null)).rejects.toThrow("no");
  });
  it("gives the cash flow", async () => {
    answer(null, { moves: [] });
    expect(await loadCashFlow(ws, null)).toEqual({ moves: [] });
  });
});
