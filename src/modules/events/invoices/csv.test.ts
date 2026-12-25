import { expect, it } from "vitest";
import { invoiceRows, paymentRows, periodSchema } from "./csv";

const base = {
  kind: "final",
  number: "OAK-0008",
  issued_on: "2027-03-31",
  due_on: "2027-04-14",
  content: {
    client: { name: "Zzyzx Client", company: null, address: "x" },
    event: { title: "Zzyzx wedding", starts_at: "2027-03-20T14:00:00Z" },
    supply_on: "2027-03-20",
    reference: "PO 9",
    credits: null,
    vat: { net_pence: 1, vat_pence: 1 },
    rates: [
      { vat_bp: 2000, gross_pence: 324990, net_pence: 270825, vat_pence: 54165 },
      { vat_bp: null, gross_pence: 30000, net_pence: 30000, vat_pence: 0 },
    ],
  },
} as never;
const words = {
  type: (k: string) => (k === "credit" ? "Credit note" : "Invoice"),
  noVat: "No VAT",
};

it("gives the accountant one row for each VAT rate, as plain numbers", () => {
  expect(invoiceRows([base], words)).toEqual([
    [
      "Invoice",
      "OAK-0008",
      "31/03/2027",
      "20/03/2027",
      "14/04/2027",
      "Zzyzx Client",
      "Zzyzx wedding",
      "20/03/2027",
      "PO 9",
      "20%",
      "2708.25",
      "541.65",
      "3249.90",
      "",
    ],
    [
      "Invoice",
      "OAK-0008",
      "31/03/2027",
      "20/03/2027",
      "14/04/2027",
      "Zzyzx Client",
      "Zzyzx wedding",
      "20/03/2027",
      "PO 9",
      "No VAT",
      "300.00",
      "0.00",
      "300.00",
      "",
    ],
  ]);
});

it("keeps a reversed payment in the file, and says so", () => {
  const p = {
    paid_on: "2027-01-08",
    refund: false,
    amount_pence: 50000,
    method: "bank" as const,
    reference: "ABC",
    reversed_at: null,
    number: "OAK-0007",
    client: "Zzyzx Client",
  };
  const w = {
    type: (refund: boolean, reversed: boolean) =>
      `${refund ? "Refund" : "Payment"}${reversed ? ", reversed" : ""}`,
    method: () => "Bank transfer",
  };
  expect(paymentRows([p, { ...p, refund: true, reversed_at: "2027-01-09T10:00:00Z" }], w)).toEqual([
    ["Payment", "08/01/2027", "OAK-0007", "Zzyzx Client", "500.00", "Bank transfer", "ABC", ""],
    [
      "Refund, reversed",
      "08/01/2027",
      "OAK-0007",
      "Zzyzx Client",
      "500.00",
      "Bank transfer",
      "ABC",
      "09/01/2027",
    ],
  ]);
});

it("takes a period of up to two years, the right way round", () => {
  const ok = (from: string, to: string) => periodSchema.safeParse({ from, to }).success;
  expect(ok("2027-01-01", "2027-03-31")).toBe(true);
  expect(ok("2027-01-01", "2027-01-01")).toBe(true);
  expect(ok("2027-03-31", "2027-01-01")).toBe(false);
  expect(ok("2024-01-01", "2027-01-01")).toBe(false);
  expect(ok("soon", "2027-01-01")).toBe(false);
});
