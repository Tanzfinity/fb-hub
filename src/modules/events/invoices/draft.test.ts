import { describe, expect, it } from "vitest";
import type { DocumentContent } from "../documents/types";
import type { InvoiceContent } from "./types";
import {
  creditDraft,
  emptyLine,
  finalDraft,
  fromContent,
  leftPerRate,
  partDraft,
  runningTotal,
  toContent,
  type InvoiceForm,
} from "./draft";

const agreed = {
  client: { name: "Zzyzx Client", company: null, address: "2 Low Road" },
  guests: 80,
  minimum: 70,
  vat: { net_pence: 0 },
  deposit_pence: 50000,
  deposit_due_on: "2027-01-08",
  payments: [
    { due_on: "2027-02-01", amount_pence: 100000 },
    { due_on: "2027-03-01", amount_pence: 60000 },
  ],
  lines: [
    {
      name: "Wedding menu",
      note: "Three courses",
      per_person: true,
      quantity: 80,
      price_pence: 4500,
      vat_bp: 2000,
      total_pence: 360000,
    },
    {
      name: "House wine",
      note: null,
      per_person: false,
      quantity: 10,
      price_pence: 2499,
      vat_bp: 2000,
      total_pence: 24990,
    },
  ],
} as unknown as DocumentContent;
const form = (patch: Partial<InvoiceForm> = {}): InvoiceForm => ({
  clientName: " Zzyzx Client ",
  clientCompany: "",
  clientAddress: "2 Low Road",
  reference: "PO 9",
  supplyOn: "",
  dueOn: "2027-01-08",
  notes: "",
  lines: [{ key: 1, name: "Deposit", note: "", quantity: "1", price: "500", vat: "2000" }],
  ...patch,
});

describe("toContent", () => {
  it("turns what was typed into the saved draft", () => {
    const r = toContent(form(), true, null);
    expect(r).toEqual({
      ok: true,
      content: {
        client_name: "Zzyzx Client",
        client_company: null,
        client_address: "2 Low Road",
        reference: "PO 9",
        supply_on: null,
        due_on: "2027-01-08",
        notes: null,
        credits: null,
        lines: [{ name: "Deposit", note: null, quantity: 1, price_pence: 50000, vat_bp: 2000 }],
      },
    });
    expect(r.ok && toContent(fromContent(r.content), true, null)).toEqual(r);
  });
  it("leaves empty lines out and names the line that is not right", () => {
    const line = (patch: object) => ({
      ...emptyLine(2),
      name: "Wine",
      price: "10",
      vat: "0",
      ...patch,
    });
    const lines = form().lines;
    expect(toContent(form({ lines: [...lines, emptyLine(2)] }), true, null).ok).toBe(true);
    for (const bad of [{ price: "ten" }, { quantity: "1.5" }, { quantity: "0" }, { name: "" }])
      expect(toContent(form({ lines: [...lines, line(bad)] }), true, null)).toEqual({
        ok: false,
        problem: { what: "line", n: 2 },
      });
  });
  it("never decides a VAT rate: one that is not chosen stops a VAT registered business", () => {
    const lines = [{ ...form().lines[0], vat: "?" }];
    expect(toContent(form({ lines }), true, null)).toEqual({
      ok: false,
      problem: { what: "rate", n: 1 },
    });
    // saved while not registered: still not chosen when it is opened again
    const r = toContent(form({ lines }), false, null);
    expect(r.ok && r.content.lines[0].vat_bp).toBe(-1);
    expect(r.ok && fromContent(r.content).lines[0].vat).toBe("?");
  });
});

describe("what is suggested", () => {
  it("a deposit: the agreed amount and date, with the VAT rate only when every line has the same one", () => {
    const d = partDraft("deposit", {
      agreed,
      details: null,
      name: "Deposit",
      event: "Zzyzx wedding",
      issued: 0,
      today: "2027-01-01",
    });
    expect(d.lines).toEqual([
      {
        key: 1,
        name: "Deposit",
        note: "Zzyzx wedding",
        quantity: "1",
        price: "500.00",
        vat: "2000",
      },
    ]);
    expect(d.dueOn).toBe("2027-01-08");
    expect(d.clientAddress).toBe("2 Low Road");
    const mixed = { ...agreed, lines: [agreed.lines[0], { ...agreed.lines[1], vat_bp: 0 }] };
    const args = { details: null, name: "Deposit", event: "", issued: 0, today: "2027-01-09" };
    expect(partDraft("deposit", { ...args, agreed: mixed }).lines[0].vat).toBe("?");
    // a day that has passed is not suggested
    expect(partDraft("deposit", { ...args, agreed }).dueOn).toBe("");
  });
  it("a part payment: the next one agreed after those already invoiced", () => {
    const args = { agreed, details: null, name: "Payment", event: "", today: "2027-01-01" };
    expect(partDraft("interim", { ...args, issued: 1 }).lines[0].price).toBe("600.00");
    expect(partDraft("interim", { ...args, issued: 2 }).lines[0].price).toBe("");
  });
  it("without a document: what the booking says", () => {
    const d = partDraft("deposit", {
      agreed: null,
      details: { contact_name: "Ann", company: "Acme", deposit_pence: 20000, deposit_due_on: null },
      name: "Deposit",
      event: "",
      issued: 0,
      today: "2027-01-01",
    });
    expect([d.clientName, d.clientCompany, d.lines[0].price, d.lines[0].vat]).toEqual([
      "Ann",
      "Acme",
      "200.00",
      "?",
    ]);
  });
  it("a final invoice charges final guests, and never fewer than the agreed minimum", () => {
    const count = (guests: number | null) =>
      finalDraft({ agreed, details: null, finalGuests: guests }).lines.map((l) => l.quantity);
    expect(count(null)).toEqual(["80", "10"]);
    expect(count(85)).toEqual(["85", "10"]);
    expect(count(60)).toEqual(["70", "10"]);
    expect(finalDraft({ agreed: null, details: null, finalGuests: 60 }).lines).toEqual([
      emptyLine(1),
    ]);
  });
  it("lines agreed before the business was VAT registered have no rate yet", () => {
    const a = { agreed: { ...agreed, vat: null }, details: null };
    expect(finalDraft({ ...a, finalGuests: null }).lines.map((l) => l.vat)).toEqual(["?", "?"]);
  });
  it("a credit note: what is left of the invoice at each rate", () => {
    const rate = (vat_bp: number | null, gross_pence: number) => ({
      vat_bp,
      gross_pence,
      net_pence: 0,
      vat_pence: 0,
    });
    const left = leftPerRate(
      [rate(2000, 50000), rate(0, 9999), rate(null, 300)],
      [[rate(2000, 20000)], [rate(0, 9999)]],
    );
    expect(left).toEqual([
      { vat_bp: 2000, gross_pence: 30000 },
      { vat_bp: null, gross_pence: 300 },
    ]);
    const client = { name: "Ann", company: null, address: "2 Low Road" };
    const line = { quantity: 2, price_pence: 15000, note: null, vat_bp: 2000 };
    const original = { client, reference: "PO 9", lines: [{ name: "Lunch", ...line }] };
    const args = { original: original as unknown as InvoiceContent, left };
    // each line says what is credited, as a credit note must
    const d = creditDraft({ ...args, whole: false, name: (bp) => `Wedding, ${bp}` });
    expect(creditDraft({ ...args, whole: true, name: () => "" }).lines).toEqual([
      { key: 1, name: "Lunch", note: "", quantity: "2", price: "150.00", vat: "2000" },
    ]);
    expect(d.lines.map((l) => [l.name, l.price, l.vat])).toEqual([
      ["Wedding, 2000", "300.00", "2000"],
      ["Wedding, null", "3.00", ""],
    ]);
    expect(d.dueOn).toBe("");
  });
});

it("adds up while typing", () => {
  expect(
    runningTotal([
      { ...emptyLine(1), quantity: "3", price: "10.50" },
      { ...emptyLine(2), price: "-1.50" },
      { ...emptyLine(3), price: "x" },
    ]),
  ).toBe(3000);
});
