import { describe, expect, it } from "vitest";
import { readAmountTable } from "./spreadsheet-amounts";
import { parseCsv } from "./spreadsheet-parse";

const rows = (text: string) => {
  const r = readAmountTable(text);
  if ("problem" in r) throw new Error(`${r.problem} ${r.names}`);
  return r.rows;
};

describe("readAmountTable", () => {
  it("a comma file reads as it always did", () => {
    const text =
      'Hotel; bar\r\nAccount,Dec 2026\r\n"Sales; rooms","1,234.50"\r\nRent,-200\r\n"Net ""x""",1034.5\r\n';
    expect(rows(text)).toEqual(parseCsv(text));
  });
  it("semicolons with decimal commas: pounds stay pounds", () => {
    expect(
      rows("Account;Dec 2026\r\nSales;1.234,50\r\nRent;-200,5\r\nLift;(1 000,25)\r\nTax;2.000\r\n"),
    ).toEqual([
      ["Account", "Dec 2026"],
      ["Sales", "1234.50"],
      ["Rent", "-200.5"],
      ["Lift", "(1000.25)"],
      ["Tax", "2000"],
    ]);
  });
  it("semicolons without a heading, where commas are as regular", () => {
    expect(rows("Sales;1234,50\nRent;200,00\n")).toEqual([
      ["Sales", "1234.50"],
      ["Rent", "200.00"],
    ]);
  });
  it("semicolons with decimal points", () => {
    expect(rows("Account;Dec 2026\nSales;1,234.50\nRent;200\n")[1]).toEqual(["Sales", "1,234.50"]);
  });
  it("tabs, with and without decimal commas", () => {
    expect(rows("Account\tDec 2026\nSales, rooms\t1,234.50\n")[1]).toEqual([
      "Sales, rooms",
      "1,234.50",
    ]);
    expect(rows("Account\tDec 2026\nSales\t1234,5\n")[1]).toEqual(["Sales", "1234.5"]);
  });
  it("a comma file with quoted decimal commas", () => {
    expect(rows('Account,Dec 2026\nSales,"1.234,50"\nRent,"5,25"\n').slice(1)).toEqual([
      ["Sales", "1234.50"],
      ["Rent", "5.25"],
    ]);
  });
  it("Excel's own line that names the separator is not a row", () => {
    expect(rows("sep=;\r\nAccount;Dec 2026\r\nSales;5\r\n")[0]).toEqual(["Account", "Dec 2026"]);
  });
  it("commas and points as decimals in one file are refused by name", () => {
    expect(readAmountTable("Account;Dec 2026\nSales;1234,50\nRent;200.25\nWages;5\n")).toEqual({
      problem: "mixedDecimals",
      names: ["Sales", "Rent"],
    });
    // With decimal commas, 1,234 is not a thousand.
    expect(readAmountTable("Account;Dec 2026\nSales;1234,50\nRent;1,234\n")).toEqual({
      problem: "mixedDecimals",
      names: ["Sales", "Rent"],
    });
  });
  it("dates and names are left alone", () => {
    expect(rows("Konto 1,5;31.12.2026\nSales;1,50\n")).toEqual([
      ["Konto 1,5", "31.12.2026"],
      ["Sales", "1.50"],
    ]);
  });
});
