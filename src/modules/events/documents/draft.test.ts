import { describe, expect, it } from "vitest";
import {
  emptyLine,
  fromContent,
  netPence,
  rateText,
  signedPence,
  startingDraft,
  sums,
  toContent,
  type DraftForm,
} from "./draft";

const line = (patch: object) => ({ ...emptyLine(1), ...patch });
const form = (patch: Partial<DraftForm> = {}): DraftForm => ({
  clientName: "Zzyzx Client",
  clientCompany: "",
  clientAddress: "",
  guests: "80",
  minimum: "70",
  validUntil: "2027-01-08",
  notes: "",
  deposit: "500",
  depositDueOn: "2027-01-08",
  payments: [{ key: 1, dueOn: "2027-02-23", amount: "1,000.00" }],
  lines: [
    line({ key: 1, name: "Wedding menu", section: "food", perPerson: true, price: "45" }),
    line({ key: 2, name: "House wine", section: "drinks", quantity: "10", price: "24.99" }),
    line({ key: 3, name: "Room hire", section: "room", quantity: "1", price: "500", vat: "" }),
    line({ key: 4, name: "Cake", section: "food", quantity: "1", price: "99.99", vat: "0" }),
    line({ key: 5, name: "Midweek discount", quantity: "1", price: "-100" }),
  ],
  ...patch,
});

describe("signedPence", () => {
  it("reads pounds, with a minus for a discount and zero for something included", () => {
    expect(signedPence("45")).toBe(4500);
    expect(signedPence("£1,234.50")).toBe(123450);
    expect(signedPence("-100.00")).toBe(-10000);
    expect(signedPence("−5")).toBe(-500); // the typographic minus some keyboards give
    expect(signedPence("0")).toBe(0);
    for (const bad of ["", "abc", "1.234", "--5", "5-", "100000.01"])
      expect(signedPence(bad), bad).toBeNull();
  });
});

describe("sums", () => {
  it("gives the same figures as the database for the same document (C5 in the SQL suite)", () => {
    expect(sums(form(), true)).toEqual({ total: 434989, vat: 62498 });
    expect(sums(form(), false)).toEqual({ total: 434989, vat: 0 });
  });
  it("leaves out what cannot be read yet", () => {
    expect(sums(form({ guests: "" }), true).total).toBe(434989 - 360000);
    expect(sums(form({ lines: [] }), true)).toEqual({ total: 0, vat: 0 });
  });
});

describe("netPence", () => {
  it("takes the VAT out of a price", () => {
    expect(netPence(12000, 2000)).toBe(10000);
    expect(netPence(1000, null)).toBe(1000);
    expect(netPence(-12000, 2000)).toBe(-10000);
  });
  it("writes a rate without needless zeros", () => {
    expect([2000, 500, 0, 1250].map(rateText)).toEqual(["20%", "5%", "0%", "12.5%"]);
  });
});

describe("toContent", () => {
  it("sends pence, whole numbers and nulls", () => {
    const r = toContent(form());
    expect(r.ok && r.content).toMatchObject({
      guests: 80,
      minimum: 70,
      deposit_pence: 50000,
      client_company: null,
      payments: [{ due_on: "2027-02-23", amount_pence: 100000 }],
    });
    expect(r.ok && r.content.lines.map((l) => [l.quantity, l.price_pence, l.vat_bp])).toEqual([
      [null, 4500, 2000],
      [10, 2499, 2000],
      [1, 50000, null],
      [1, 9999, 0],
      [1, -10000, 2000],
    ]);
  });
  it("drops empty lines and payments", () => {
    const r = toContent(
      form({ lines: [emptyLine(9)], payments: [{ key: 1, dueOn: "", amount: "" }], deposit: "" }),
    );
    expect(r.ok && r.content).toMatchObject({ lines: [], payments: [], deposit_pence: null });
  });
  it("names the first thing to put right", () => {
    const bad = (patch: Partial<DraftForm>) => {
      const r = toContent(form(patch));
      return r.ok ? null : r.problem;
    };
    expect(bad({ guests: "lots" })).toEqual({ what: "guests" });
    expect(bad({ minimum: "81" })).toEqual({ what: "minimum" });
    expect(bad({ deposit: "ten" })).toEqual({ what: "deposit" });
    expect(bad({ lines: [line({ name: "", price: "5" })] })).toEqual({ what: "line", n: 1 });
    expect(bad({ lines: [line({ name: "Bar", price: "" })] })).toEqual({ what: "line", n: 1 });
    expect(bad({ lines: [line({ name: "Bar", price: "5", quantity: "0" })] })).toEqual({
      what: "line",
      n: 1,
    });
    expect(bad({ payments: [{ key: 1, dueOn: "", amount: "5" }] })).toEqual({
      what: "payment",
      n: 1,
    });
  });
  it("comes back the same after being saved and opened again", () => {
    const r = toContent(form());
    if (!r.ok) throw new Error("not valid");
    const again = toContent(fromContent(r.content));
    expect(again).toEqual(r);
  });
});

describe("startingDraft", () => {
  it("starts from the booking, so nothing is typed twice", () => {
    expect(
      startingDraft({
        guests: 60,
        details: {
          contact_name: "Zzyzx Client",
          company: "Zzyzx Ltd",
          deposit_pence: 25000,
          deposit_due_on: "2027-01-20",
          deposit_paid_on: null,
        },
        today: "2026-12-25",
      }),
    ).toMatchObject({
      clientName: "Zzyzx Client",
      clientCompany: "Zzyzx Ltd",
      guests: "60",
      deposit: "250.00",
      depositDueOn: "2027-01-20",
      validUntil: "2027-01-08",
      lines: [],
    });
  });
});
