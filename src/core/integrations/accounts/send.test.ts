// Finance Part 5, tasks 7 and 8: what is sent, and when a bill is already there. Money and "never twice" first.
import { describe, expect, it } from "vitest";
import {
  closeNames,
  matchSupplier,
  prepare,
  sameBill,
  vatParts,
  type SendBill,
  type SendFacts,
  type There,
} from "./send.ts";

const n = BigInt;
const bill = (more: Partial<SendBill> = {}): SendBill => ({
  mark: "TH-0123456789",
  credit: false,
  capital: false,
  supplier: "Riverside Fish Ltd",
  contact: undefined,
  number: "INV-4821",
  billDate: "2026-12-10",
  dueDate: "2027-01-09",
  net: n(10000),
  vat: n(2000),
  url: "https://hub.example/app/x/finance/costs/1",
  accounts: { sure: ["a-food"], maybe: [] },
  account: null,
  split: null,
  options: [],
  option: null,
  whole: false,
  mixedVat: false,
  noVat: {},
  notSame: [],
  ...more,
});
const there = (more: Partial<There> = {}): There => ({
  id: "x1",
  credit: false,
  status: "approved",
  contact: "c1",
  supplier: "Riverside Fish Ltd",
  number: "INV-4821",
  billDate: "2026-12-10",
  dueDate: null,
  total: n(12000),
  vat: n(2000),
  owed: n(12000),
  paid: n(0),
  credited: n(0),
  currency: "GBP",
  accounts: ["a-food"],
  text: ["Fish"],
  print: "p",
  payments: [],
  ...more,
});
const facts: SendFacts = {
  lockedTo: "2026-09-30",
  shortCode: "!abc",
  accounts: [
    { id: "a-food", code: "310", name: "Food bought", tax: "ZERORATEDINPUT", active: true },
    { id: "a-clean", code: "408", name: "Cleaning", tax: "INPUT2", active: true },
    { id: "a-old", code: "499", name: "Old", tax: "INPUT2", active: false },
    { id: "a-round", code: "860", name: "Rounding", tax: "NONE", active: true },
  ],
  rounding: "a-round",
  rates: [
    { type: "INPUT2", percent: 20, active: true },
    { type: "RRINPUT", percent: 5, active: true },
    { type: "ZERORATEDINPUT", percent: 0, active: true },
    { type: "EXEMPTINPUT", percent: 0, active: true },
    { type: "NONE", percent: 0, active: true },
  ],
};

describe("VAT, to the penny", () => {
  it.each([
    // net, vat, percent, what is left for the rounding line
    [10000, 2000, 20, 0],
    [10000, 500, 5, 0],
    [10000, 0, 0, 0],
    [3333, 667, 20, 0],
    [3333, 660, 20, -7],
    [3333, 677, 20, 10],
  ])("%i and %i is %i %%, rounding %i", (net, vat, percent, rounding) => {
    expect(vatParts(n(net), n(vat))).toEqual({ kind: "one", percent, rounding: n(rounding) });
  });
  it("is two parts when it is not one rate, and only then", () => {
    expect(vatParts(n(10000), n(1200))).toEqual({ kind: "two", at20: n(6000), rest: n(4000) });
    // 11p away is not rounding
    expect(vatParts(n(3333), n(655))).toEqual({ kind: "two", at20: n(3275), rest: n(58) });
  });
  it("refuses more VAT than there can be", () => {
    expect(vatParts(n(10000), n(2011))).toEqual({ kind: "never" });
    expect(vatParts(n(10000), n(2010))).toEqual({ kind: "one", percent: 20, rounding: n(10) });
  });
  it("every bill of 1p to £40 with every VAT there can be adds up to itself", () => {
    const wrong: string[] = [];
    const calc = (x: bigint, pc: number) => (x * n(pc) * n(2) + n(100)) / n(200);
    for (let net = 1; net <= 4000; net += 7)
      for (let vat = 0; vat <= Math.round(net / 5) + 10; vat += 3) {
        const p = vatParts(n(net), n(vat));
        const right =
          p.kind === "one"
            ? n(net) + calc(n(net), p.percent) + p.rounding === n(net + vat) &&
              p.rounding <= n(10) &&
              p.rounding >= n(-10)
            : p.kind !== "two" ||
              (p.at20 + p.rest === n(net) && calc(p.at20, 20) === n(vat) && p.rest > n(0));
        if (!right) wrong.push(`${net} ${vat}`);
      }
    expect(wrong).toEqual([]);
  });
});

describe("the same supplier", () => {
  it.each([
    ["Riverside Fish Ltd", "riverside fish ltd", "same"],
    ["Riverside Fish Ltd", "Riverside Fish Limited", "close"],
    ["Riverside Fish", "Riverside Fishmongers", "close"],
    ["Smith & Sons", "Smith and Sons", "close"],
    ["Bookers", "Booker", "close"],
    ["Fish Riverside", "Riverside Fish Co", "close"],
    ["Brakes", "Bidfood", "other"],
    ["BT", "EE", "other"],
    ["Practice Wines", "Practice Butcher", "other"],
  ])("%s and %s: %s", (a, b, how) => expect(closeNames(a, b)).toBe(how));
  it("takes the same name, asks for a close one, and a new one is new", () => {
    const c = (id: string, name: string) => ({ id, name });
    expect(matchSupplier("Bidfood", [c("1", "BIDFOOD"), c("2", "Bidfoods")])).toEqual({ id: "1" });
    expect(matchSupplier("Bidfood", [c("2", "Bidfoods"), c("3", "Brakes")])).toEqual({
      close: [c("2", "Bidfoods")],
    });
    expect(matchSupplier("Bidfood", [c("3", "Brakes")])).toEqual({ id: null });
  });
});

describe("a bill that could be there already", () => {
  const cases: [string, Partial<SendBill>, Partial<There>, "same" | "ask" | "none"][] = [
    ["supplier, number, date and total", {}, {}, "same"],
    ["the number in other letters", { number: "inv-4821" }, {}, "same"],
    [
      "our own mark, whatever was changed since",
      {},
      { text: ["Bill · Taventra Hub TH-0123456789"], number: "9", total: n(1) },
      "same",
    ],
    ["the number written differently", { number: "4821" }, {}, "ask"],
    ["the number with noughts in front", { number: "0004821" }, {}, "ask"],
    ["the same number with another total", {}, { total: n(12001) }, "ask"],
    ["the same number on another day", {}, { billDate: "2026-12-12" }, "ask"],
    [
      "another name, same number, day and total",
      {},
      { supplier: "R F Trading", contact: "c9" },
      "ask",
    ],
    [
      "a close name, same day and total",
      {},
      { supplier: "Riverside Fishmongers", contact: "c9", number: "77" },
      "ask",
    ],
    ["no number here, same supplier and day", { number: null }, { total: n(5) }, "ask"],
    ["no number there, same supplier and day", {}, { number: null, total: n(5) }, "ask"],
    [
      "no number, same supplier and total, three days apart",
      { number: null },
      { billDate: "2026-12-13" },
      "ask",
    ],
    [
      "no number and another supplier, same day and total",
      { number: null },
      { supplier: "Bidfood", contact: "c9", number: null },
      "ask",
    ],
    [
      "another number, same supplier and day, another total",
      {},
      { number: "INV-5000", total: n(5) },
      "none",
    ],
    ["another number, same supplier, day and total", {}, { number: "INV-5000" }, "ask"],
    [
      "another supplier with the same number only",
      {},
      { supplier: "Bidfood", contact: "c9", total: n(5) },
      "none",
    ],
    [
      "the remembered supplier under another name",
      { contact: "c9" },
      { supplier: "R F Trading", contact: "c9" },
      "same",
    ],
    ["typed there without a day yet", {}, { billDate: null }, "ask"],
    ["the same figures in euros", {}, { currency: "EUR" }, "ask"],
    [
      "euros, no number, same supplier and day",
      { number: null },
      { currency: "EUR", total: n(5) },
      "ask",
    ],
    ["deleted there", {}, { status: "deleted" }, "none"],
    ["voided there", {}, { status: "voided" }, "none"],
    ["a credit note with the same number", {}, { credit: true }, "none"],
  ];
  it.each(cases)("%s", (_, b, t, want) => {
    for (const accounts of [["a-food"], ["a-wages"], ["a-unmatched"], []]) {
      const got = sameBill(bill(b), [there({ ...t, accounts })]);
      expect("same" in got ? "same" : "ask" in got ? "ask" : "none").toBe(want);
    }
  });
  it("two that are the same: a person says which", () => {
    expect(sameBill(bill(), [there(), there({ id: "x2" })])).toMatchObject({
      ask: [{ id: "x1" }, { id: "x2" }],
    });
  });
  it("one that a person said is another one is not asked about again, and not joined", () => {
    expect(sameBill(bill({ notSame: ["x1"] }), [there()])).toEqual({ none: true });
  });
});

describe("the draft", () => {
  const ready = (
    b: Partial<SendBill> = {},
    f: Partial<SendFacts> = {},
    found: There[] = [],
    contacts = [{ id: "c1", name: "Riverside Fish Ltd" }],
  ) => prepare(bill(b), { ...facts, ...f }, contacts, found);
  it("is the bill, and nothing else", () => {
    expect(ready()).toEqual({
      draft: {
        credit: false,
        contact: { id: "c1", name: "Riverside Fish Ltd" },
        number: "INV-4821",
        billDate: "2026-12-10",
        dueDate: "2027-01-09",
        url: "https://hub.example/app/x/finance/costs/1",
        lines: [
          {
            text: "Bill INV-4821 · Taventra Hub TH-0123456789",
            account: { id: "a-food", code: "310" },
            net: n(10000),
            tax: "INPUT2",
            option: null,
          },
        ],
        net: n(10000),
        vat: n(2000),
        total: n(12000),
      },
    });
  });
  it("puts a difference of pence on Xero's own rounding line, and the total stays", () => {
    const d = ready({ net: n(3333), vat: n(660) });
    expect(d).toMatchObject({
      draft: {
        net: n(3326),
        vat: n(667),
        total: n(3993),
        lines: [
          { net: n(3333) },
          { net: n(-7), tax: "NONE", account: { id: "a-round", code: "860" } },
        ],
      },
    });
    expect(ready({ net: n(3333), vat: n(660) }, { rounding: null })).toEqual({ stop: "rounding" });
  });
  it("asks before it calls a part of a bill free of VAT", () => {
    const b = { net: n(10000), vat: n(1200) };
    expect(ready(b)).toEqual({ stop: "mixed_vat", detail: { at20: "6000", rest: "4000" } });
    expect(ready({ ...b, mixedVat: true })).toMatchObject({
      draft: {
        net: n(10000),
        vat: n(1200),
        total: n(11200),
        lines: [
          { net: n(6000), tax: "INPUT2" },
          { net: n(4000), tax: "ZERORATEDINPUT" },
        ],
      },
    });
  });
  it("without VAT: as the account says, else as a person says once", () => {
    expect(ready({ vat: n(0) })).toMatchObject({ draft: { lines: [{ tax: "ZERORATEDINPUT" }] } });
    const b = { vat: n(0), accounts: { sure: ["a-clean"], maybe: [] } };
    expect(ready(b)).toEqual({
      stop: "no_vat",
      detail: {
        account: "a-clean",
        account_name: "Cleaning",
        choices: ["ZERORATEDINPUT", "EXEMPTINPUT", "NONE"],
      },
    });
    expect(ready({ ...b, noVat: { "a-clean": "EXEMPTINPUT" } })).toMatchObject({
      draft: { lines: [{ tax: "EXEMPTINPUT" }] },
    });
    expect(ready({ ...b, noVat: { "a-clean": "INPUT2" } })).toMatchObject({ stop: "no_vat" });
  });
  it("never uses a rate that is not that rate in this organisation", () => {
    const rates = facts.rates.map((r) => (r.type === "INPUT2" ? { ...r, percent: 17.5 } : r));
    expect(ready({}, { rates })).toEqual({ stop: "vat_rate" });
  });
  it.each([
    ["locked", { billDate: "2026-09-30" }],
    ["capital", { capital: true }],
    ["number", { number: "№ 7" }],
    ["vat_too_much", { vat: n(2011) }],
    ["account", { accounts: { sure: [], maybe: [] } }],
    ["account", { accounts: { sure: ["a-old"], maybe: [] } }],
    ["no_part", { split: "s1", options: [] }],
  ])("stops, and says why: %s", (stop, b) =>
    expect(ready(b as Partial<SendBill>)).toMatchObject({ stop }),
  );
  it("several accounts, or only one that is for something else: a person says which, once", () => {
    const two = { accounts: { sure: ["a-food", "a-clean"], maybe: [] } };
    expect(ready(two)).toEqual({
      stop: "which_account",
      detail: {
        accounts: [
          { id: "a-food", name: "Food bought" },
          { id: "a-clean", name: "Cleaning" },
        ],
      },
    });
    expect(ready({ accounts: { sure: [], maybe: ["a-clean"] } })).toMatchObject({
      stop: "which_account",
    });
    expect(ready({ ...two, account: "a-clean" })).toMatchObject({
      draft: { lines: [{ account: { id: "a-clean" } }] },
    });
    // remembered, but not matched to this any more
    expect(ready({ ...two, account: "a-round" })).toMatchObject({ stop: "which_account" });
  });
  it("the part of the split is the property's one", () => {
    const o = (id: string) => ({ id, name: id });
    expect(ready({ split: "s1", options: [o("o1")] })).toMatchObject({
      draft: { lines: [{ option: { split: "s1", option: "o1" } }] },
    });
    expect(ready({ split: "s1", options: [o("o1"), o("o2")] })).toEqual({
      stop: "which_part",
      detail: { parts: [o("o1"), o("o2")] },
    });
    expect(ready({ split: "s1", options: [o("o1"), o("o2")], option: "o2" })).toMatchObject({
      draft: { lines: [{ option: { option: "o2" } }] },
    });
    expect(ready({ split: "s1", options: [], whole: true })).toMatchObject({
      draft: { lines: [{ option: null }] },
    });
  });
  it("a supplier: the same, a close one once, a new one", () => {
    const close = [{ id: "c2", name: "Riverside Fishmongers" }];
    expect(ready({}, {}, [], close)).toEqual({
      stop: "which_supplier",
      detail: { suppliers: close },
    });
    expect(ready({ contact: "c2" }, {}, [], close)).toMatchObject({
      draft: { contact: { id: "c2" } },
    });
    expect(ready({ contact: null }, {}, [], close)).toMatchObject({
      draft: { contact: { id: null, name: "Riverside Fish Ltd" } },
    });
  });
  it("is not made when the bill is there, whatever else is open", () => {
    expect(ready({ accounts: { sure: [], maybe: [] } }, {}, [there()])).toMatchObject({
      same: { id: "x1" },
    });
    expect(ready({ number: "4821" }, {}, [there()])).toMatchObject({ ask: [{ id: "x1" }] });
    // the month was locked in Xero after the bill got there: it is found, and nobody is asked to add it
    expect(
      ready({ billDate: "2026-09-10" }, {}, [there({ billDate: "2026-09-10" })]),
    ).toMatchObject({ same: { id: "x1" } });
    expect(ready({ billDate: "2026-09-10" })).toEqual({
      stop: "locked",
      detail: { to: "2026-09-30" },
    });
  });
  it("a credit note is one, with our mark and without a day to pay", () => {
    expect(ready({ credit: true })).toMatchObject({
      draft: {
        credit: true,
        dueDate: null,
        lines: [{ text: "Credit note INV-4821 · Taventra Hub TH-0123456789" }],
      },
    });
  });
});
