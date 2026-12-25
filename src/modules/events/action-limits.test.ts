import { beforeEach, expect, it, vi } from "vitest";

/** Free text is bounded before it is sent; the database keeps its own rules and wording. */
const rpc = vi.fn();
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/site-origin", () => ({ siteOrigin: async () => "https://hub.test" }));
vi.mock("@/core/server-action", () => {
  class ActionError extends Error {}
  return {
    ActionError,
    invalidInput: async () => {
      throw new ActionError("invalid");
    },
    throwDbError: vi.fn(),
    runAction: async (_: unknown, __: unknown, fn: (c: unknown) => unknown) =>
      fn({ ws: { organisation: { id: "o" } }, supabase: { rpc }, t: (k: string) => k, base: "" }),
  };
});
const { recordSignature } = await import("./documents/actions");
const { reversePayment } = await import("./invoices/actions");
const id = "11111111-1111-4111-8111-111111111111";
const form = (o: Record<string, string>) => {
  const fd = new FormData();
  Object.entries(o).forEach(([k, v]) => fd.set(k, v));
  return fd;
};
beforeEach(() => rpc.mockReset().mockResolvedValue({ data: null, error: null }));

it("sends a signatory's name of a sensible length, trimmed", async () => {
  const send = (name: string) =>
    recordSignature({} as never, form({ documentId: id, name, signedOn: "2026-12-25" }));
  await send("  Zoë Smith ");
  expect(rpc.mock.calls[0][1]).toMatchObject({ p_name: "Zoë Smith" });
  await expect(send("x".repeat(121))).rejects.toThrow("invalid");
  expect(rpc).toHaveBeenCalledTimes(1);
});

it("sends a reason of a sensible length; an empty one still gets the database's own message", async () => {
  const send = (reason: string) => reversePayment({} as never, form({ paymentId: id, reason }));
  await send("Typed twice");
  await send("");
  expect(rpc.mock.calls.map((c) => c[1].p_reason)).toEqual(["Typed twice", ""]);
  await expect(send("x".repeat(301))).rejects.toThrow("invalid");
  expect(rpc).toHaveBeenCalledTimes(2);
});
