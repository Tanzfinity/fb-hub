// The practice Xero of demos: the same reading of the same kind of answers, from files in this folder. It calls nobody and
// has no key. Its "sign-in page" is a page of Taventra Hub that says it is practice.
import { IntegrationError } from "../errors.ts";
import type { Transport } from "../types.ts";
import accountsFile from "./fixtures/accounts.json" with { type: "json" };
import bankAccounts from "./fixtures/bank-accounts.json" with { type: "json" };
import bankSummary from "./fixtures/bank-summary.json" with { type: "json" };
import billsFile from "./fixtures/bills.json" with { type: "json" };
import connections from "./fixtures/connections.json" with { type: "json" };
import organisations from "./fixtures/organisations.json" with { type: "json" };
import profitAndLoss from "./fixtures/profit-and-loss.json" with { type: "json" };
import taxRates from "./fixtures/tax-rates.json" with { type: "json" };
import tracking from "./fixtures/tracking-categories.json" with { type: "json" };
import type { AccountsProvider, Bill, Section, Split } from "./provider.ts";
import type { There } from "./send.ts";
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

/** Who the bills of the file are from: the practice's suppliers. */
const contacts = [
  ...new Map(
    billsFile.answer.Invoices.map((b) => [
      b.Contact.ContactID,
      { ...b.Contact, ContactStatus: "ACTIVE" },
    ]),
  ).values(),
];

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
  const bills = JSON.parse(moved) as { InvoiceID: string; Status: string; DateString: string }[];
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
  if (method === "GET" && pathname.endsWith("/Accounts"))
    return ok(searchParams.has("where") ? bankAccounts.answer : accountsFile.answer);
  if (method === "GET" && pathname.endsWith("/TaxRates")) return ok(taxRates.answer);
  if (method === "GET" && pathname.endsWith("/Contacts")) {
    const word = (searchParams.get("searchTerm") ?? "").toLowerCase();
    return ok({ Contacts: contacts.filter((c) => c.Name.toLowerCase().includes(word)) });
  }
  if (method === "GET" && pathname.endsWith("/CreditNotes")) return ok({ CreditNotes: [] });
  const one = method === "GET" && /\/Invoices\/([\w-]+)$/.exec(pathname);
  if (one) {
    const bill = [...practiceBills("AUTHORISED", ""), ...practiceBills("PAID", "")].find(
      (b) => b.InvoiceID === one[1],
    );
    return bill ? ok({ Invoices: [bill] }) : { status: 404, text: "" };
  }
  if (method === "GET" && pathname.endsWith("/Reports/BankSummary")) return ok(bankSummary.answer);
  if (method === "GET" && pathname.endsWith("/Invoices")) {
    const where = searchParams.get("where") ?? "";
    const [from, before] = [...where.matchAll(/DateTime\((\d{4}),(\d{2}),(\d{2})\)/g)].map((d) =>
      d.slice(1).join("-"),
    );
    const status = searchParams.get("Statuses");
    if (!from || searchParams.get("page") !== "1") return ok({ Invoices: [] });
    // without a status: somebody looks for a bill that could be there already
    return ok({
      Invoices: status
        ? practiceBills(status, from, before)
        : [...practiceBills("AUTHORISED", from), ...practiceBills("PAID", from)],
    });
  }
  return { status: 404, text: "" };
};

/** What was sent to the practice, as the database remembers it: the practice itself keeps nothing. */
export type PracticeSent = {
  id: string;
  credit: boolean;
  supplier: string;
  number: string | null;
  bill_date: string;
  due_date: string | null;
  total_pence: string;
  vat_pence: string;
  accounts: string[];
  gone: boolean;
  /** Whole days since it went. */
  days: number;
  today: string;
  /** One of the practice's own bills that a bill here was joined to: it stays as it was read then. Nothing else is given with it. */
  joined?: Omit<There, "total" | "vat" | "owed" | "paid" | "credited" | "payments"> & {
    bill_date: string | null;
    due_date: string | null;
    total: string;
    vat: string;
    owed: string;
    paid: string;
    credited: string;
    payments: { id: string; on: string; pence: string }[];
  };
};

/** A day later somebody there approves it, two days later it is paid: so a demo shows what comes back. */
function practiceSent(s: PracticeSent): There {
  if (s.joined) {
    const { bill_date, due_date, ...j } = s.joined;
    return {
      ...j,
      billDate: bill_date,
      dueDate: due_date,
      total: BigInt(j.total),
      vat: BigInt(j.vat),
      owed: BigInt(j.owed),
      paid: BigInt(j.paid),
      credited: BigInt(j.credited),
      currency: j.currency ?? "GBP",
      text: [],
      payments: j.payments.map((p) => ({ ...p, pence: BigInt(p.pence) })),
    };
  }
  const paid = s.days >= 2 && !s.credit && !s.gone;
  const total = BigInt(s.total_pence);
  const on = new Date(Date.parse(s.today) - (s.days - 2) * 86_400_000).toISOString().slice(0, 10);
  return {
    id: s.id,
    credit: s.credit,
    status: s.gone ? "deleted" : paid ? "paid" : s.days >= 1 ? "approved" : "draft",
    contact: null,
    supplier: s.supplier,
    number: s.number,
    billDate: s.bill_date,
    dueDate: s.due_date,
    total,
    vat: BigInt(s.vat_pence),
    owed: paid ? BigInt(0) : total,
    paid: paid ? total : BigInt(0),
    credited: BigInt(0),
    currency: "GBP",
    accounts: s.accounts,
    text: [],
    print: "practice",
    payments: paid ? [{ id: `practice-${s.id}`, on, pence: total }] : [],
  };
}

/**
 * The organisation that an example business is joined to (private.demo_finance_xero). Its books are kept with that connection, because
 * they have to fit that business: read again at night, they say what they said.
 */
export const EXAMPLE_ORG = "example";
/** public.fin_link_practice_books(). Pence as text. */
export type PracticeBooks = {
  name: string;
  split: Split;
  accounts: { id: string; name: string; tax: string }[];
  /** YYYY-MM: one amount for each account and option. A month that is not here has nothing in it. */
  months: Record<
    string,
    { id: string; name: string; section: Section; option: string | null; pence: string }[]
  >;
  bank: { id: string; name: string; pence: string }[];
  /** Bills that somebody typed there. */
  bills: {
    id: string;
    supplier: string;
    number: string | null;
    bill_date: string;
    due_date: string | null;
    total: string;
    vat: string;
    accounts: string[];
  }[];
};
const once = (s: There, i: number, all: There[]) => all.findIndex((x) => x.id === s.id) === i;
const typedThere = (b: PracticeBooks["bills"][number]): There => ({
  id: b.id,
  credit: false,
  currency: "GBP",
  status: "approved",
  contact: null,
  supplier: b.supplier,
  number: b.number,
  billDate: b.bill_date,
  dueDate: b.due_date,
  total: BigInt(b.total),
  vat: BigInt(b.vat),
  owed: BigInt(b.total),
  paid: BigInt(0),
  credited: BigInt(0),
  accounts: b.accounts,
  text: [],
  print: "practice",
  payments: [],
});

/** As a reading of kept bills gives it. The practice knows no amount for each account, so the first has it all. */
const keptThere = (s: There): Bill => ({
  id: s.id,
  supplier: s.supplier,
  number: s.number,
  billDate: s.billDate!,
  dueDate: s.dueDate,
  total: s.total,
  vat: s.vat,
  owed: s.owed,
  paid: s.paid,
  lines: s.accounts
    .slice(0, 1)
    .map((account) => ({ account: account ?? "", pence: s.total - s.vat })),
  payments: s.payments.map(({ on, pence }) => ({ on, pence })),
});

/** signInPage: the address of the practice page in this app. known: what was sent before. books: those of EXAMPLE_ORG. */
export function createMockXero(
  signInPage: string,
  known: () => Promise<PracticeSent[]> = async () => [],
  books: () => Promise<PracticeBooks | null> = async () => null,
): AccountsProvider {
  const xero = createXero({
    transport: practiceTransport,
    clientId: "practice",
    clientSecret: "practice",
    returnUrl: signInPage,
  });
  const own = async (org: string) => (org === EXAMPLE_ORG ? await books() : null);
  // a bill of those books that was joined is known as well: then it is as it was read
  const sent = async (org: string) =>
    [
      ...(await known()).map(practiceSent),
      ...((await own(org))?.bills ?? []).map(typedThere),
    ].filter(once);
  return {
    ...xero,
    key: "mock_xero",
    signInUrl: (state) => `${signInPage}?state=${encodeURIComponent(state)}`,
    exchange: async (code) => {
      if (code !== PRACTICE_CODE) throw new IntegrationError("auth", "sign-in");
      return NO_KEYS;
    },
    renew: async () => NO_KEYS,
    organisation: async (keys, org) => {
      if (org !== EXAMPLE_ORG) return xero.organisation(keys, org);
      const b = await own(org);
      return b && { id: org, name: b.name, currency: "GBP", lockedTo: null };
    },
    splits: async (keys, org, archived) =>
      org === EXAMPLE_ORG
        ? [(await own(org))?.split].filter((s) => s !== undefined)
        : xero.splits(keys, org, archived),
    profitAndLoss: async (keys, org, month, split) => {
      if (org !== EXAMPLE_ORG) return xero.profitAndLoss(keys, org, month, split);
      const rows = ((await own(org))?.months[month] ?? []).map((r) => ({
        ...r,
        pence: BigInt(r.pence),
      }));
      if (split) return rows;
      const whole = new Map<string, (typeof rows)[number]>();
      for (const r of rows)
        whole.set(r.id, {
          ...r,
          option: null,
          pence: r.pence + (whole.get(r.id)?.pence ?? BigInt(0)),
        });
      return [...whole.values()];
    },
    bankBalances: async (keys, org, day) =>
      org === EXAMPLE_ORG
        ? ((await own(org))?.bank ?? []).map((a) => ({ ...a, pence: BigInt(a.pence) }))
        : xero.bankBalances(keys, org, day),
    bills: async (keys, org, from, paidFrom) => {
      const { bills, skipped } =
        org === EXAMPLE_ORG
          ? { bills: [], skipped: 0 }
          : await xero.bills(keys, org, from, paidFrom);
      const mine = (await sent(org))
        .filter((s) => !s.credit && s.billDate !== null && s.billDate >= from)
        .filter((s) => s.status === "approved" || (s.status === "paid" && s.billDate! >= paidFrom))
        .map(keptThere);
      return {
        bills: [...bills, ...mine.filter((m) => bills.every((b) => b.id !== m.id))],
        skipped,
      };
    },
    sendFacts: async (keys, org) => {
      if (org !== EXAMPLE_ORG) return xero.sendFacts(keys, org);
      return {
        ...(await xero.sendFacts(keys, FIRST)),
        lockedTo: null,
        accounts: ((await own(org))?.accounts ?? []).map((a) => ({
          ...a,
          code: null,
          active: true,
        })),
      };
    },
    near: async (keys, org, q) =>
      [
        ...(org === EXAMPLE_ORG ? [] : await xero.near(keys, org, q)),
        ...(await sent(org)).filter((s) => s.credit === q.credit),
      ].filter(once),
    sendDraft: async (_keys, _org, d) => ({
      ...practiceSent({
        id: crypto.randomUUID(),
        credit: d.credit,
        supplier: d.contact.name,
        number: d.number,
        bill_date: d.billDate,
        due_date: d.dueDate,
        total_pence: d.total.toString(),
        vat_pence: d.vat.toString(),
        accounts: d.lines.map((l) => l.account.id),
        gone: false,
        days: 0,
        today: d.billDate,
      }),
      text: d.lines.map((l) => l.text),
    }),
    attach: async () => {},
    one: async (keys, org, { id, credit }) =>
      (await sent(org)).find((s) => s.id === id) ??
      // one of its own bills
      (org === EXAMPLE_ORG ? null : await xero.one(keys, org, { id, credit })),
    removeDraft: async (_keys, org, { id }) => {
      const s = (await sent(org)).find((x) => x.id === id);
      return s ? { ...s, status: s.status === "draft" ? "deleted" : s.status } : null;
    },
    sent: async (_keys, org) => sent(org),
  };
}
