// The practice Xero of demos: the same reading of the same kind of answers, from files in this folder. It calls nobody and
// has no key. Its "sign-in page" is a page of Taventra Hub that says it is practice.
import { IntegrationError } from "../errors.ts";
import type { Transport } from "../types.ts";
import bankAccounts from "./fixtures/bank-accounts.json" with { type: "json" };
import bankSummary from "./fixtures/bank-summary.json" with { type: "json" };
import billsFile from "./fixtures/bills.json" with { type: "json" };
import connections from "./fixtures/connections.json" with { type: "json" };
import organisations from "./fixtures/organisations.json" with { type: "json" };
import profitAndLoss from "./fixtures/profit-and-loss.json" with { type: "json" };
import tracking from "./fixtures/tracking-categories.json" with { type: "json" };
import type { AccountsProvider } from "./provider.ts";
import { NO_KEYS } from "./session.ts";
import { createXero } from "./xero.ts";

export const PRACTICE_CODE = "practice";

type Cell = { Value: string; Attributes?: unknown };
type Row = { RowType: string; Title?: string; Cells?: Cell[]; Rows?: Row[] };
const pounds = (pence: number) =>
  `${pence < 0 ? "-" : ""}${Math.trunc(Math.abs(pence) / 100)}.${String(Math.abs(pence) % 100).padStart(2, "0")}`;
const MINE = "2026-11";
const FIRST = Object.keys(organisations.answers)[0];
const KITCHEN = /^(Food|Drinks|Discounts)/;

/**
 * The report of the file for another month, company or split: the same accounts with other amounts, always the same for the
 * same question, and every sum worked out again. With a split: the kitchen's accounts are the restaurant's, wages are shared,
 * the rest has no department. November 2026 of the first company is the file itself.
 */
function practiceReport(month: string, org: string, split: boolean) {
  const body = structuredClone(profitAndLoss.answer) as {
    Reports: { ReportTitles: string[]; Rows: Row[] }[];
  };
  const report = body.Reports[0];
  const first = org === FIRST;
  const age = Number(month.slice(0, 4)) * 12 + Number(month.slice(5));
  const percent = first && month === MINE ? 100 : (first ? 86 : 140) + ((age * 7) % 29);
  const profit = [0, 0, 0];
  const row = (c: Cell, parts: number[]): Cell[] => {
    const cell = (pence: number): Cell => ({ ...c, Value: pounds(pence) });
    const total = parts.reduce((a, b) => a + b, 0);
    return split ? [c, ...parts.map(cell), cell(total)] : [c, cell(total)];
  };
  for (const section of report.Rows) {
    if (section.RowType === "Header") {
      section.Cells = [
        "",
        ...(split ? ["Restaurant", "Rooms", "Unassigned", "Total"] : [month]),
      ].map((Value) => ({ Value }));
      continue;
    }
    const sum = [0, 0, 0];
    for (const r of section.Rows ?? []) {
      const [name, amount] = r.Cells!;
      if (r.RowType === "SummaryRow") r.Cells = row(name, sum);
      else if (!name.Attributes) r.Cells = row(name, profit);
      else {
        const pence = Math.round((Math.round(Number(amount.Value) * 100) * percent) / 100);
        const some = Math.round(pence * 0.6);
        const parts = KITCHEN.test(name.Value)
          ? [pence, 0, 0]
          : name.Value === "Wages"
            ? [some, pence - some, 0]
            : [0, 0, pence];
        parts.forEach((p, i) => (sum[i] += p));
        r.Cells = row(name, parts);
      }
    }
    const sign = /income/i.test(section.Title ?? "") ? 1 : -1;
    sum.forEach((p, i) => (profit[i] += sign * p));
  }
  return body;
}

/** The bills of the file, with every day moved by as much as today is from the day that they were written for. */
function practiceBills(status: string, from: string, before = "9999") {
  const DAY = 86_400_000;
  const today = Date.parse(new Date().toISOString().slice(0, 10));
  const move = today - Date.parse(billsFile.writtenFor);
  const moved = JSON.stringify(billsFile.answer.Invoices)
    .replace(/\/Date\((\d+)\+0000\)\//g, (_, ms) => `/Date(${Number(ms) + move}+0000)/`)
    .replace(/(\d{4}-\d{2}-\d{2})T00:00:00/g, (_, d) =>
      new Date(Math.round((Date.parse(d) + move) / DAY) * DAY).toISOString().slice(0, 19),
    );
  const bills = JSON.parse(moved) as { Status: string; DateString: string }[];
  return bills.filter((b) => {
    const on = b.DateString.slice(0, 10);
    return b.Status === status && on >= from && on < before;
  });
}

const ok = (body: unknown) => ({ status: 200, text: JSON.stringify(body) });

/** Answers as Xero would, from the files; an address that is not in them is refused. */
export const practiceTransport: Transport = async ({ url, method, headers }) => {
  const { pathname, searchParams } = new URL(url);
  const org = headers["xero-tenant-id"];
  if (pathname === "/connections" && method === "GET") return ok(connections.answer);
  if (pathname.startsWith("/connections/") && method === "DELETE") return { status: 204, text: "" };
  if (method === "GET" && pathname.endsWith("/Organisation")) {
    const one = organisations.answers[org as keyof typeof organisations.answers];
    return one ? ok(one) : { status: 403, text: "" };
  }
  if (method === "GET" && pathname.endsWith("/TrackingCategories")) return ok(tracking.answer);
  if (method === "GET" && pathname.endsWith("/Reports/ProfitAndLoss")) {
    const split = searchParams.get("trackingCategoryID");
    if (split === null || split === tracking.answer.TrackingCategories[0].TrackingCategoryID)
      return ok(
        practiceReport((searchParams.get("fromDate") ?? MINE).slice(0, 7), org, split !== null),
      );
  }
  if (method === "GET" && pathname.endsWith("/Accounts")) return ok(bankAccounts.answer);
  if (method === "GET" && pathname.endsWith("/Reports/BankSummary")) return ok(bankSummary.answer);
  if (method === "GET" && pathname.endsWith("/Invoices")) {
    const where = searchParams.get("where") ?? "";
    const [from, before] = [...where.matchAll(/DateTime\((\d{4}),(\d{2}),(\d{2})\)/g)].map((d) =>
      d.slice(1).join("-"),
    );
    if (from && searchParams.get("page") === "1")
      return ok({ Invoices: practiceBills(searchParams.get("Statuses") ?? "", from, before) });
  }
  return { status: 404, text: "" };
};

/** signInPage: the address of the practice page in this app. */
export function createMockXero(signInPage: string): AccountsProvider {
  const xero = createXero({
    transport: practiceTransport,
    clientId: "practice",
    clientSecret: "practice",
    returnUrl: signInPage,
  });
  return {
    ...xero,
    key: "mock_xero",
    signInUrl: (state) => `${signInPage}?state=${encodeURIComponent(state)}`,
    exchange: async (code) => {
      if (code !== PRACTICE_CODE) throw new IntegrationError("auth", "sign-in");
      return NO_KEYS;
    },
    renew: async () => NO_KEYS,
  };
}
