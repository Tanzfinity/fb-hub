import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CountEntry } from "./count-outbox";

/** What the action sends to the database; public.fin_hand_in_count() checks it again (supabase/tests/fin_till_counts_test.sql). */
const rpc = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@/core/server-action", () => ({
  invalidInput: () => ({ status: "error", message: "invalid" }),
  runAction: async (_: unknown, __: unknown, fn: (c: unknown) => Promise<object>) => ({
    status: "success",
    ...(await fn({
      ws: { organisation: { id: "org-1" } },
      supabase: { rpc },
      t: (k: string) => k,
    })),
  }),
}));
const { handInCount } = await import("./count-actions");

const ID = "7d3f1c52-8f0e-4c5f-9a1b-2f6f0c1d2e3f";
const entry: CountEntry = {
  clientId: ID,
  orgSlug: "acme",
  till: ID,
  tillName: "Bar till",
  day: "2026-11-13",
  countedAt: "2026-11-13T23:00:00.000Z",
  payload: {
    notes: { "5000": 1, "2000": 0, "1000": 0, "500": 0 },
    coins_pence: 0,
    card_pence: -1250,
    reason: null,
    paid_out: [],
    billed: 1,
  },
};
const sent = "2026-11-14T01:00:00.000Z";

beforeEach(() => rpc.mockReset().mockResolvedValue({ error: null }));

describe("handInCount", () => {
  it("sends a slip below zero, what the person was told, and both times of the phone's clock", async () => {
    expect(await handInCount(entry, sent)).toMatchObject({ status: "success" });
    expect(rpc.mock.calls[0]).toEqual([
      "fin_hand_in_count",
      expect.objectContaining({
        p_payload: { ...entry.payload, counted_at: entry.countedAt, sent_at: sent },
      }),
    ]);
  });
  it("refuses cash below zero before the database", async () => {
    const payload = { ...entry.payload, coins_pence: -1 };
    expect(await handInCount({ ...entry, payload }, sent)).toMatchObject({ status: "error" });
    expect(rpc).not.toHaveBeenCalled();
  });
});
