import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Workspace } from "@/core/tenancy";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc }) }));
const { loadCashFlow } = await import("./cash-load");

const ws = { organisation: { id: "org-1" } } as Workspace;
const answer = (error: { code: string; message: string } | null, data: unknown = null) =>
  rpc.mockResolvedValue({ data, error });

/** The Finance overview shows everything else when the cash flow is not there yet. */
describe("loadCashFlow", () => {
  beforeEach(() => rpc.mockReset());

  it.each(["55P03", "57014"])("is empty while the months are worked out (%s)", async (code) => {
    answer({ code, message: "not yet" });
    expect(await loadCashFlow(ws, null)).toBeNull();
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
