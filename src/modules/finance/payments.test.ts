import { describe, expect, it } from "vitest";
import { creditsFor, owedGroups, payItems, payTotals, toPay } from "./payments";
import { payBillsSchema, paymentsFromSchema, regularCostSchema, useCreditSchema } from "./schemas";

const bill = (over: object = {}) => ({
  id: "a",
  supplier_name: "Acme",
  company_id: "c1",
  due_date: "2026-12-30" as string | null,
  net_pence: 10_000,
  vat_pence: 2_000,
  left_pence: 12_000 as number | null,
  pay_state: "unpaid" as string | null,
  is_credit: false,
  approval: "not_needed",
  ...over,
});

describe("payments", () => {
  it("takes what is left, or the whole bill while payments aren't recorded", () => {
    expect(toPay(bill({ left_pence: 500 }))).toBe(500);
    expect(toPay(bill({ left_pence: 0 }))).toBe(0);
    expect(toPay(bill({ left_pence: null }))).toBe(12_000);
  });

  it("puts each bill in one group by its last day to pay, and never a credit note", () => {
    const groups = owedGroups(
      [
        bill({ id: "late", pay_state: "late", due_date: "2026-12-26" }),
        bill({ id: "today", due_date: "2026-12-27" }),
        bill({ id: "six", due_date: "2027-01-02" }),
        bill({ id: "seven", due_date: "2027-01-03" }),
        bill({ id: "month", due_date: "2027-01-25" }),
        bill({ id: "later", due_date: "2027-01-26" }),
        bill({ id: "none", due_date: null }),
        bill({ id: "credit", is_credit: true }),
      ],
      "2026-12-27",
    );
    expect(groups.map((g) => [g.key, g.bills.map((b) => b.id), g.pence])).toEqual([
      ["late", ["late"], 12_000],
      ["week", ["today", "six"], 24_000],
      ["month", ["seven", "month"], 24_000],
      ["later", ["later"], 12_000],
      ["undated", ["none"], 12_000],
    ]);
    expect(owedGroups([bill({ id: "x", due_date: null })], "2026-12-27")).toHaveLength(1);
  });

  it("adds up what is typed for the ticked bills, and says which amount can't be right", () => {
    const rows = [
      { id: "a", seen: "1", left: 12_000 },
      { id: "b", seen: "2", left: 30_050 },
      { id: "c", seen: "3", left: 100 },
    ];
    expect(payTotals(rows, { a: "120.00", b: "300.50" })).toEqual({
      count: 2,
      pence: 42_050,
      wrong: [],
    });
    expect(payTotals(rows, { a: "120.01", b: "", c: "x" })).toEqual({
      count: 3,
      pence: 0,
      wrong: ["a", "b", "c"],
    });
    // a bill that has left the list since is not sent
    expect(payTotals(rows, { gone: "5.00" })).toEqual({ count: 0, pence: 0, wrong: [] });
    expect(payItems(rows, { b: "300.50", gone: "1" })).toEqual([
      { bill_id: "b", amount_pence: 30_050, seen: "2" },
    ]);
  });

  it("offers a credit note only for bills of the same supplier and company", () => {
    const credit = bill({ id: "k", is_credit: true, supplier_name: "ACME " });
    const list = [
      credit,
      bill({ id: "same", approval: "approved" }),
      bill({ id: "other", supplier_name: "Other" }),
      bill({ id: "company", company_id: "c2" }),
      bill({ id: "paid", left_pence: 0 }),
      bill({ id: "waits", approval: "waiting" }),
      bill({ id: "asked", approval: "sent_back" }),
    ];
    expect(creditsFor(credit, list).map((b) => b.id)).toEqual(["same"]);
    expect(creditsFor(list[1], list).map((b) => b.id)).toEqual(["k"]);
  });
});

describe("what the payment forms send", () => {
  const id = "3f0f6b5e-6f0b-4b7e-9d5a-0d5e4f5b6a11";
  const items = JSON.stringify([{ bill_id: id, amount_pence: 100, seen: "2026-12-27" }]);
  const form = { paidOn: "2026-12-27", method: "bank", reference: " BACS 7 ", items };
  const word = (r: { success: boolean; error?: { issues: { message: string }[] } }) =>
    r.error?.issues[0].message;

  it("takes a payment for several bills", () => {
    expect(payBillsSchema.parse(form)).toEqual({
      paidOn: "2026-12-27",
      method: "bank",
      reference: "BACS 7",
      items: [{ bill_id: id, amount_pence: 100, seen: "2026-12-27" }],
    });
  });

  it("names the part to correct", () => {
    const say = (over: object) => word(payBillsSchema.safeParse({ ...form, ...over }));
    expect(say({ paidOn: "2026-02-30" })).toBe("paidOn");
    expect(say({ method: "credit" })).toBe("payMethod");
    expect(say({ reference: "x".repeat(81) })).toBe("payReference");
    expect(say({ items: "[]" })).toBe("payItems");
    expect(say({ items: "not json" })).toBe("payItems");
    expect(say({ items: items.replace("100", "1.5") })).toBe("payItems");
    const many = JSON.stringify(Array(201).fill(JSON.parse(items)[0]));
    expect(say({ items: many })).toBe("payMany");
    expect(
      word(
        useCreditSchema.safeParse({
          credit: id,
          bill: "",
          amount: "5",
          creditSeen: "a",
          billSeen: "b",
        }),
      ),
    ).toBe("creditPick");
  });

  it("starts payments in a month, or not at all", () => {
    expect(paymentsFromSchema.parse({ paymentsFrom: "2027-01-01" }).paymentsFrom).toBe(
      "2027-01-01",
    );
    expect(paymentsFromSchema.parse({ paymentsFrom: "" }).paymentsFrom).toBeNull();
    expect(word(paymentsFromSchema.safeParse({ paymentsFrom: "2027-01-02" }))).toBe("paymentsFrom");
  });

  it("says when a monthly cost is paid", () => {
    const cost = { locationId: id, name: "Rent", line: "rent", net: "3000", from: "2026-01-01" };
    const say = (over: object) => regularCostSchema.safeParse({ ...cost, ...over });
    expect(say({}).data).toMatchObject({
      vat_pence: 0,
      pay_day: null,
      pay_every: 1,
      pay_month: null,
    });
    expect(say({ vat: "600", payDay: "5", payEvery: "3", payMonth: "3" }).data).toMatchObject({
      vat_pence: 60_000,
      pay_day: 5,
      pay_every: 3,
      pay_month: 3,
    });
    // a month left over from another choice is not sent
    expect(say({ payEvery: "1", payMonth: "3" }).data).toMatchObject({ pay_month: null });
    expect(word(say({ payEvery: "3" }))).toBe("payMonth");
    expect(word(say({ payDay: "32" }))).toBe("payDay");
    expect(word(say({ payEvery: "2" }))).toBe("payEvery");
  });
});
