import { describe, expect, it, vi } from "vitest";
import { sendBill, type KeptBill } from "./bill-outbox";

const page = { blob: new Blob(["x"]), kind: "jpg" as const };
const bill: KeptBill = {
  clientId: "c",
  userId: "u",
  orgSlug: "acme",
  orgId: "o",
  location: "l",
  supplier: null,
  supplierName: null,
  delivery: null,
  pages: [page, { ...page, kind: "pdf" }],
  at: "2026-12-30T09:00:00.000Z",
};

describe("sendBill", () => {
  it("sends the pages in their order, then the bill with their names", async () => {
    let n = 0;
    const upload = vi.fn(async () => `page-${++n}`);
    const hand = vi.fn(async () => ({ ok: true }));
    expect(await sendBill(bill, { upload, hand, refusedPage: "no" })).toEqual({ state: "sent" });
    expect(hand).toHaveBeenCalledWith(bill, ["page-1", "page-2"]);
  });
  it("keeps the bill when the signal goes half way, before or after the photos", async () => {
    const gone = async () => {
      throw new Error("offline");
    };
    const hand = vi.fn(async () => ({ ok: true }));
    const first = vi.fn().mockResolvedValueOnce("page-1").mockImplementationOnce(gone);
    expect(await sendBill(bill, { upload: first, hand, refusedPage: "no" })).toEqual({
      state: "later",
    });
    expect(hand).not.toHaveBeenCalled();
    expect(
      await sendBill(bill, { upload: async () => "p", hand: gone, refusedPage: "no" }),
    ).toEqual({ state: "later" });
    const busy = async () => ({ ok: false, retry: true });
    expect(
      await sendBill(bill, { upload: async () => "p", hand: busy, refusedPage: "no" }),
    ).toEqual({ state: "later" });
  });
  it("says why it was refused, by the bucket or by the database", async () => {
    const hand = async () => ({ ok: false, message: "This property is closed." });
    expect(await sendBill(bill, { upload: async () => "p", hand, refusedPage: "no" })).toEqual({
      state: "refused",
      message: "This property is closed.",
    });
    expect(await sendBill(bill, { upload: async () => false, hand, refusedPage: "no" })).toEqual({
      state: "refused",
      message: "no",
    });
  });
});
