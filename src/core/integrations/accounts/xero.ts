// Xero's calls. Facts from Xero's documentation, read 01/01/2027 (developer.xero.com: guides/oauth2/auth-flow, tenants,
// limits and scopes; api/accounting/reports, accounts, invoices and organisation). Not yet tried against Xero itself: task 10 does that.
// Every error names the part that failed and nothing that came in an answer: no key, no name, no amount.
import { IntegrationError } from "../errors.ts";
import type { Transport } from "../types.ts";
import {
  netProfit,
  penceFromText,
  Unanswered,
  type AccountAmount,
  type AccountsProvider,
  type BankBalance,
  type Bill,
  type Keys,
  type Organisation,
  type ProviderDeps,
  type Section,
  type Split,
} from "./provider.ts";
import type { Draft, Named, SendFacts, There } from "./send.ts";

export const XERO_SIGN_IN = "https://login.xero.com/identity/connect/authorize";
const TOKEN = "https://identity.xero.com/connect/token";
const CONNECTIONS = "https://api.xero.com/connections";
const API = "https://api.xero.com/api.xro/2.0";

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const wrong = (part: string) => new IntegrationError("validation", `${part}: not as expected`);
function text(v: unknown, part: string): string {
  if (typeof v !== "string" || v.trim() === "") throw wrong(part);
  return v;
}
function list(v: unknown, part: string): Json[] {
  if (!Array.isArray(v) || !v.every(isObject)) throw wrong(part);
  return v;
}
function parse(body: string, part: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    throw wrong(part);
  }
}

/** "/Date(1717200000000+0000)/" as the day it stands for. */
function day(v: unknown, part: string): string | null {
  if (v === undefined || v === null || v === "") return null;
  const m = typeof v === "string" && /^\/Date\((-?\d+)(?:[+-]\d{4})?\)\/$/.exec(v);
  if (!m) throw wrong(part);
  return new Date(Number(m[1])).toISOString().slice(0, 10);
}

/** The later one of its two locks. */
const lockOf = (o: Json) =>
  [day(o.PeriodLockDate, "lock date"), day(o.EndOfYearLockDate, "lock date")]
    .filter((d) => d !== null)
    .sort()
    .at(-1) ?? null;

/** Xero lists the organisation but doesn't open it for this person: they lost access there, or it is closed. */
class NotOpen extends IntegrationError {}

export function createXero(deps: ProviderDeps): AccountsProvider {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  const mostWait = deps.mostWait ?? 30;

  let left: number | null = null;

  /** One call; "too many calls" waits as long as Xero says, up to three times, unless it is the day's allowance. */
  async function call(part: string, request: Parameters<Transport>[0]) {
    for (let tries = 1; ; tries++) {
      const answer = await deps.transport(request);
      const head = answer.headers ?? {};
      const day = Number(head["x-daylimit-remaining"] ?? NaN);
      if (Number.isFinite(day)) left = day;
      if (answer.status !== 429) return answer;
      const wait = Number(head["retry-after"] ?? "60");
      if (head["x-rate-limit-problem"]?.toLowerCase() === "day") {
        left = 0;
        throw new IntegrationError("rate_limited", "the day's calls are used up");
      }
      if (tries === 3 || !(wait >= 0 && wait <= mostWait))
        throw new IntegrationError("rate_limited", part);
      await sleep(wait * 1000);
    }
  }
  function good(status: number, part: string) {
    if (status >= 200 && status < 300) return;
    if (status === 401) throw new IntegrationError("auth", part);
    if (status === 408 || status === 504) throw new IntegrationError("timeout", part);
    if (status >= 500) throw new IntegrationError("fault", `${part}: ${status}`);
    throw new IntegrationError(status === 403 ? "config" : "validation", `${part}: ${status}`);
  }
  async function get(
    part: string,
    url: string,
    keys: Keys,
    org?: string,
    changedSince?: string,
  ): Promise<unknown> {
    const answer = await call(part, {
      url,
      method: "GET",
      headers: {
        Authorization: `Bearer ${keys.access}`,
        Accept: "application/json",
        ...(org ? { "xero-tenant-id": org } : {}),
        ...(changedSince ? { "If-Modified-Since": `${changedSince}T00:00:00` } : {}),
      },
    });
    if (org && answer.status === 403) throw new NotOpen("config", `${part}: 403`);
    good(answer.status, part);
    return parse(answer.text, part);
  }

  async function token(part: string, form: Record<string, string>): Promise<Keys> {
    const answer = await call(part, {
      url: TOKEN,
      method: "POST",
      headers: {
        Authorization: `Basic ${btoa(`${deps.clientId}:${deps.clientSecret}`)}`,
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: new URLSearchParams(form).toString(),
    });
    if (answer.status === 400 || answer.status === 401) {
      // invalid_grant: this sign-in is over. Anything else is about Taventra Hub's own id, secret or address.
      let why: unknown;
      try {
        why = JSON.parse(answer.text)?.error;
      } catch {
        why = null;
      }
      throw new IntegrationError(why === "invalid_grant" ? "auth" : "config", part);
    }
    good(answer.status, part);
    const body = parse(answer.text, part);
    if (!isObject(body)) throw wrong(part);
    if (typeof body.expires_in !== "number" || !(body.expires_in > 0)) throw wrong(part);
    return {
      access: text(body.access_token, part),
      refresh: text(body.refresh_token, part),
      expiresAt: new Date(now() + body.expires_in * 1000).toISOString(),
    };
  }

  /** The joined organisations; an accountant's own practice is not one. */
  async function connections(keys: Keys) {
    const part = "connections";
    return list(await get(part, CONNECTIONS, keys), part)
      .filter((c) => text(c.tenantType, part) === "ORGANISATION")
      .map((c) => ({ id: text(c.id, part), org: text(c.tenantId, part) }));
  }
  async function details(keys: Keys, org: string): Promise<Organisation> {
    const part = "organisation";
    const body = await get(part, `${API}/Organisation`, keys, org);
    const [o, ...more] = list(isObject(body) ? body.Organisations : null, part);
    if (!o || more.length > 0) throw wrong(part);
    return {
      id: org,
      name: text(o.Name, part),
      currency: text(o.BaseCurrency, part),
      lockedTo: lockOf(o),
    };
  }

  const KINDS = {
    bill: { path: "Invoices", type: "ACCPAY", id: "InvoiceID", many: "Invoices" },
    credit: { path: "CreditNotes", type: "ACCPAYCREDIT", id: "CreditNoteID", many: "CreditNotes" },
  };
  const kindOf = (credit: boolean) => (credit ? KINDS.credit : KINDS.bill);
  const headers = (keys: Keys, org: string) => ({
    Authorization: `Bearer ${keys.access}`,
    Accept: "application/json",
    "xero-tenant-id": org,
  });
  /** Every page of one question. since: only what changed after it. skip: one that can't be read is left out, where nothing is concluded from that. */
  async function documents(
    part: string,
    credit: boolean,
    query: Record<string, string>,
    keys: Keys,
    org: string,
    { since, skip = false }: { since?: string; skip?: boolean } = {},
  ): Promise<There[]> {
    const kind = kindOf(credit);
    const all: There[] = [];
    for (let page = 1; ; page++) {
      if (page > MOST_PAGES) throw wrong(`${part}: too many`);
      const q = new URLSearchParams({ ...query, page: String(page), pageSize: String(PAGE) });
      const answer = await call(part, {
        url: `${API}/${kind.path}?${q}`,
        method: "GET",
        headers: { ...headers(keys, org), ...(since ? { "If-Modified-Since": since } : {}) },
      });
      if (since && answer.status === 304) return all;
      good(answer.status, part);
      const body = parse(answer.text, part);
      const some = list(isObject(body) ? body[kind.many] : null, part);
      for (const one of some) {
        // the question was not understood: these are sales, or something else
        if (one.Type !== kind.type) throw wrong(`${part}: a kind`);
        try {
          all.push(readThere(one, credit));
        } catch (e) {
          if (!skip) throw e;
        }
      }
      if (some.length < PAGE) return all;
    }
  }
  async function one(keys: Keys, org: string, which: { id: string; credit: boolean }) {
    const part = "one bill";
    const kind = kindOf(which.credit);
    const answer = await call(part, {
      url: `${API}/${kind.path}/${encodeURIComponent(which.id)}`,
      method: "GET",
      headers: headers(keys, org),
    });
    if (answer.status === 404) return null;
    good(answer.status, part);
    return readOne(parse(answer.text, part), which.credit, part);
  }
  function readOne(body: unknown, credit: boolean, part: string): There {
    const [found, ...more] = list(isObject(body) ? body[kindOf(credit).many] : null, part);
    if (!found || more.length > 0) throw wrong(part);
    return readThere(found, credit);
  }

  return {
    key: "xero",

    async sendFacts(keys, org) {
      const part = "accounts";
      const [o, a, t] = [
        await get("organisation", `${API}/Organisation`, keys, org),
        await get(part, `${API}/Accounts`, keys, org),
        await get("tax rates", `${API}/TaxRates`, keys, org),
      ];
      const [there] = list(isObject(o) ? o.Organisations : null, "organisation");
      if (!there) throw wrong("organisation");
      const accounts = list(isObject(a) ? a.Accounts : null, part);
      const words = (v: unknown) => (typeof v === "string" && v !== "" ? v : null);
      return {
        lockedTo: lockOf(there),
        shortCode: words(there.ShortCode),
        accounts: accounts
          .filter((x) => x.Type !== "BANK")
          .map((x) => ({
            id: text(x.AccountID, part),
            code: words(x.Code),
            name: text(x.Name, part),
            tax: words(x.TaxType),
            active: x.Status === "ACTIVE",
          })),
        rounding: words(accounts.find((x) => x.SystemAccount === "ROUNDING")?.AccountID),
        rates: list(isObject(t) ? t.TaxRates : null, "tax rates").map((r) => ({
          type: text(r.TaxType, "tax rates"),
          percent: Number(r.EffectiveRate),
          active: r.Status === "ACTIVE" && r.CanApplyToExpenses !== false,
        })),
      } satisfies SendFacts;
    },

    callsLeft: () => left,

    async near(keys, org, { credit, number, billDate }) {
      const part = "looking for a bill";
      const around = (days: number) =>
        new Date(Date.parse(billDate) + days * 86_400_000)
          .toISOString()
          .slice(0, 10)
          .replaceAll("-", ",");
      const type = kindOf(credit).type;
      const where = `Type=="${type}" AND Date>=DateTime(${around(-31)}) AND Date<=DateTime(${around(31)})`;
      const found = await documents(part, credit, { where }, keys, org);
      // the same number on a day far away; only bills can be asked for by number, and a comma would be two numbers
      if (!credit && number && !number.includes(","))
        found.push(
          ...(await documents(
            part,
            credit,
            { where: `Type=="${type}"`, InvoiceNumbers: number },
            keys,
            org,
          )),
        );
      return [...new Map(found.map((f) => [f.id, f])).values()].filter(
        (f) => f.status !== "deleted" && f.status !== "voided",
      );
    },

    async suppliers(keys, org, name) {
      const part = "suppliers";
      const words = name.split(/[^\p{L}\p{N}]+/u).filter((w) => w !== "");
      const word = words.find((w) => w.length >= 3 && !/^the$/i.test(w)) ?? words[0] ?? name;
      // a few letters less, so that "Bookers" finds "Booker"
      const short = word.length > 6 ? word.slice(0, Math.max(5, word.length - 2)) : word;
      // and only as far as an accent, so that "Café" finds "Cafe"
      const even = /^[ -~]{3,}/.exec(short)?.[0];
      const search = even ?? short;
      const all: Named[] = [];
      for (let page = 1; ; page++) {
        if (page > MOST_PAGES) throw wrong(`${part}: too many`);
        const q = new URLSearchParams({
          searchTerm: search,
          summaryOnly: "true",
          page: String(page),
          pageSize: String(PAGE),
        });
        const body = await get(part, `${API}/Contacts?${q}`, keys, org);
        const some = list(isObject(body) ? body.Contacts : null, part);
        for (const c of some)
          if ((c.ContactStatus ?? "ACTIVE") === "ACTIVE")
            all.push({ id: text(c.ContactID, part), name: text(c.Name, part) });
        if (some.length < PAGE) return all;
      }
    },

    async sendDraft(keys, org, draft, key) {
      const part = "a draft";
      const kind = kindOf(draft.credit);
      let answer: Awaited<ReturnType<typeof call>>;
      try {
        answer = await call(part, {
          url: `${API}/${kind.path}`,
          method: "PUT",
          headers: {
            ...headers(keys, org),
            "Content-Type": "application/json",
            "Idempotency-Key": key,
          },
          body: JSON.stringify({ [kind.many]: [draftBody(draft)] }),
        });
      } catch (e) {
        // "too many calls" is said before anything is made; a line that broke says nothing
        if (e instanceof IntegrationError && e.code === "rate_limited") throw e;
        throw new Unanswered(part);
      }
      const { status } = answer;
      // 408 and 409: it may be working on the same request still
      if (status === 408 || status === 409 || status >= 500 || (status >= 300 && status < 400))
        throw new Unanswered(`${part}: ${status}`);
      good(status, part);
      try {
        return readOne(parse(answer.text, part), draft.credit, part);
      } catch {
        throw new Unanswered(`${part}: its answer`);
      }
    },

    async attach(keys, org, to, file) {
      const part = "a photo";
      const answer = await call(part, {
        url: `${API}/${kindOf(to.credit).path}/${encodeURIComponent(to.id)}/Attachments/${encodeURIComponent(file.name)}`,
        method: "PUT",
        headers: { ...headers(keys, org), "Content-Type": file.type },
        body: new Uint8Array(file.bytes),
      });
      good(answer.status, part);
    },

    one,

    async removeDraft(keys, org, which) {
      const part = "removing a draft";
      const kind = kindOf(which.credit);
      const now = await one(keys, org, which);
      if (!now || now.status !== "draft" || now.print !== which.print) return now;
      const answer = await call(part, {
        url: `${API}/${kind.path}/${encodeURIComponent(which.id)}`,
        method: "POST",
        headers: { ...headers(keys, org), "Content-Type": "application/json" },
        body: JSON.stringify({ [kind.many]: [{ [kind.id]: which.id, Status: "DELETED" }] }),
      });
      good(answer.status, part);
      return readOne(parse(answer.text, part), which.credit, part);
    },

    async sent(keys, org, { bills, credits, since }) {
      const part = "bills that were sent";
      const all: There[] = [];
      for (const credit of [false, true]) {
        const ids = credit ? credits : bills;
        const type = `Type=="${kindOf(credit).type}"`;
        const some = credit ? 20 : 40;
        for (let i = 0; i < ids.length; i += some) {
          const these = ids.slice(i, i + some);
          // the list of credit notes knows no IDs: it would give all of them, those of guests too
          const query: Record<string, string> = credit
            ? {
                where: `${type} AND (${these.map((id) => `CreditNoteID==guid("${id}")`).join(" OR ")})`,
              }
            : { IDs: these.join(",") };
          all.push(...(await documents(part, credit, query, keys, org, { skip: true })));
        }
        if (since !== null)
          all.push(
            ...(await documents(part, credit, { where: type }, keys, org, {
              since: new Date(since).toISOString().slice(0, 19),
              skip: true,
            })),
          );
      }
      return [...new Map(all.map((f) => [f.id, f])).values()];
    },

    signInUrl(state, scopes) {
      const q = {
        response_type: "code",
        client_id: deps.clientId,
        redirect_uri: deps.returnUrl,
        scope: scopes.join(" "),
        state,
      };
      // %20 between the permissions, as in Xero's own example
      return `${XERO_SIGN_IN}?${Object.entries(q)
        .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
        .join("&")}`;
    },
    exchange: (code) =>
      token("sign-in", { grant_type: "authorization_code", code, redirect_uri: deps.returnUrl }),
    renew: (keys) => token("renewal", { grant_type: "refresh_token", refresh_token: keys.refresh }),

    async organisations(keys) {
      const all: Organisation[] = [];
      for (const c of await connections(keys)) {
        try {
          all.push(await details(keys, c.org));
        } catch (e) {
          // one that this person may not open doesn't keep the others away
          if (!(e instanceof NotOpen)) throw e;
        }
      }
      return all;
    },
    async organisation(keys, org) {
      if (!(await connections(keys)).some((c) => c.org === org)) return null;
      return details(keys, org).catch((e) => {
        if (e instanceof NotOpen) return null;
        throw e;
      });
    },

    async splits(keys, org, archived = false) {
      const part = "tracking categories";
      const url = `${API}/TrackingCategories${archived ? "?includeArchived=true" : ""}`;
      const body = await get(part, url, keys, org);
      return list(isObject(body) ? body.TrackingCategories : null, part)
        .filter((c) => archived || c.Status === "ACTIVE")
        .map((c) => ({
          id: text(c.TrackingCategoryID, part),
          name: text(c.Name, part),
          options: list(c.Options, part)
            .filter((o) => archived || o.Status === "ACTIVE")
            .map((o) => ({ id: text(o.TrackingOptionID, part), name: text(o.Name, part) })),
        }));
    },

    async profitAndLoss(keys, org, month, split) {
      const part = "profit and loss";
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new IntegrationError("config", "the month");
      const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0));
      const q = new URLSearchParams({
        fromDate: `${month}-01`,
        toDate: last.toISOString().slice(0, 10),
        standardLayout: "true",
        ...(split ? { trackingCategoryID: split.id } : {}),
      });
      return readProfitAndLoss(
        await get(part, `${API}/Reports/ProfitAndLoss?${q}`, keys, org),
        split,
      );
    },

    async bankBalances(keys, org, day) {
      const part = "bank accounts";
      const where = encodeURIComponent('Type=="BANK"');
      const body = await get(part, `${API}/Accounts?where=${where}`, keys, org);
      const accounts = list(isObject(body) ? body.Accounts : null, part)
        .filter(
          (a) => a.Type === "BANK" && a.Status !== "ARCHIVED" && a.BankAccountType !== "CREDITCARD",
        )
        .map((a) => ({
          id: text(a.AccountID, part),
          name: text(a.Name, part),
          // [A] the documentation doesn't say in which currency the report shows this one: then there is no balance
          pounds: (a.CurrencyCode ?? "GBP") === "GBP",
        }));
      if (accounts.length === 0) return [];
      // the bank summary and not the balance sheet: that one is for the end of a month
      const url = `${API}/Reports/BankSummary?fromDate=${day}&toDate=${day}`;
      const closing = readBankSummary(await get("bank summary", url, keys, org));
      return accounts.map(({ id, name, pounds }): BankBalance => {
        const pence = closing.get(id) ?? null;
        return { id, name, pence: pounds ? pence : null };
      });
    },

    async bills(keys, org, from, paidFrom) {
      const part = "bills";
      const found = new Map<string, Bill>();
      let skipped = 0;
      const on = (d: string) => `DateTime(${d.replaceAll("-", ",")})`;
      // open ones first: one that is paid between the two questions is then paid, and not lost
      const questions: { status: string; since: string; before?: string }[] = [
        { status: "AUTHORISED", since: from },
        { status: "PAID", since: from > paidFrom ? from : paidFrom },
      ];
      // an older bill that was paid in the last months: that payment may be later than the balance
      if (from < paidFrom) questions.push({ status: "PAID", since: from, before: paidFrom });
      for (const { status, since, before } of questions) {
        for (let page = 1; ; page++) {
          if (page > MOST_PAGES) throw wrong(`${part}: too many`);
          const q = new URLSearchParams({
            where: `Type=="ACCPAY" AND Date>=${on(since)}${before ? ` AND Date<${on(before)}` : ""}`,
            Statuses: status,
            // by a thing that never changes: by the last change, a bill could move to a page that was read already
            order: "InvoiceID",
            page: String(page),
            pageSize: String(PAGE),
          });
          const body = await get(part, `${API}/Invoices?${q}`, keys, org, before);
          const some = list(isObject(body) ? body.Invoices : null, part);
          for (const one of some) {
            // the question was not understood: these are not bills, or not approved ones
            if (one.Type !== "ACCPAY" || one.Status !== status) throw wrong(`${part}: a kind`);
            const bill = readBill(one);
            if (bill === null) skipped++;
            else if (bill.total > BigInt(0)) found.set(bill.id, bill);
          }
          if (some.length < PAGE) break;
        }
      }
      return { bills: [...found.values()], skipped };
    },

    async disconnect(keys, org) {
      const part = "disconnect";
      const found = (await connections(keys)).find((c) => c.org === org);
      if (!found) return;
      const answer = await call(part, {
        url: `${CONNECTIONS}/${encodeURIComponent(found.id)}`,
        method: "DELETE",
        headers: { Authorization: `Bearer ${keys.access}`, Accept: "application/json" },
      });
      if (answer.status !== 404) good(answer.status, part);
    },
  };
}

// The standard layout's headings. One that is not here stops the read: a guess could turn a cost into income.
const HEADINGS: [RegExp, Section][] = [
  [/^(less )?cost of (sales|goods sold)$/, "cost_of_sales"],
  [/^(plus )?other income$/, "other_income"],
  [/^(trading )?(income|revenue|turnover|sales)$/, "income"],
  [/^(less )?((operating|other|administrative) )?(expenses|costs|overheads)$/, "expenses"],
];
const sectionOf = (title: unknown): Section | null => {
  const t = typeof title === "string" ? title.trim().toLowerCase().replace(/\s+/g, " ") : "";
  return HEADINGS.find(([re]) => re.test(t))?.[1] ?? null;
};
const cells = (row: Json, part: string) => list(row.Cells, part);
const value = (cell: Json | undefined) =>
  typeof cell?.Value === "string" ? cell.Value.trim() : "";

/**
 * Every account of the report, once for each column. Sub-totals are left out, and the sum has to be the report's own net
 * profit in every column, so a section or a sign that was read wrongly is an error and never a figure.
 * With a split the columns carry only names: the options', "Unassigned" and "Total" [A: to be confirmed with Xero's demo company].
 */
export function readProfitAndLoss(body: unknown, split?: Split): AccountAmount[] {
  const part = "profit and loss";
  const [report, ...more] = list(isObject(body) ? body.Reports : null, part);
  if (!report || more.length > 0 || report.ReportID !== "ProfitAndLoss") throw wrong(part);
  const rows = list(report.Rows, part);
  const header = rows.find((r) => r.RowType === "Header");
  if (!header) throw wrong(`${part}: heading`);
  const names = cells(header, part).slice(1).map(value);
  const columns = split
    ? names.map((name) => {
        // a column says only its name: two options that are called the same can't be told apart
        const [option, ...others] = split.options.filter((o) => o.name.trim() === name);
        if (others.length > 0) throw wrong(`${part}: two options with one name`);
        if (option) return { option: option.id, total: false };
        if (name === "Unassigned") return { option: null, total: false };
        if (name === "Total") return { option: null, total: true };
        throw wrong(`${part}: a column of the split`);
      })
    : names.map(() => ({ option: null, total: true }));
  const distinct = new Set(names).size === names.length;
  const totals = columns.filter((c) => c.total).length;
  if (!distinct || (split ? totals > 1 || totals === columns.length : columns.length !== 1))
    throw wrong(`${part}: columns`);

  const accounts: { id: string; name: string; section: Section; amounts: bigint[] }[] = [];
  let profit: bigint[] | null = null;
  const amounts = (row: Json) => {
    const cs = cells(row, part).slice(1);
    if (cs.length !== columns.length) throw wrong(`${part}: a row's columns`);
    return cs.map((c) => penceFromText(value(c)));
  };
  for (const section of rows) {
    if (section.RowType === "Header") continue;
    if (section.RowType !== "Section") throw wrong(`${part}: a kind of row`);
    for (const row of list(section.Rows ?? [], part)) {
      if (row.RowType === "SummaryRow") continue;
      if (row.RowType !== "Row") throw wrong(`${part}: a kind of row`);
      const first = cells(row, part)[0];
      const id = list(first?.Attributes ?? [], part).find((a) => a.Id === "account")?.Value;
      if (id === undefined) {
        const label = value(first).toLowerCase();
        if (/^net (profit|loss|income)$|^(profit|loss) for the (year|period)$/.test(label)) {
          if (profit) throw wrong(`${part}: net profit`);
          profit = amounts(row);
        } else if (label !== "gross profit" && label !== "operating profit")
          throw wrong(`${part}: a line without an account`);
        continue;
      }
      const which = sectionOf(section.Title);
      if (!which) throw wrong(`${part}: a section's heading`);
      const account = text(id, part);
      if (accounts.some((a) => a.id === account)) throw wrong(`${part}: an account twice`);
      accounts.push({
        id: account,
        name: text(first?.Value, part),
        section: which,
        amounts: amounts(row),
      });
    }
  }
  // A month without accounts is empty, not nought.
  if (accounts.length === 0) {
    if (profit?.some((p) => p !== BigInt(0))) throw wrong(`${part}: net profit`);
    return [];
  }
  if (!profit) throw wrong(`${part}: net profit`);
  const pick = (i: number): AccountAmount[] =>
    accounts.map((a) => ({
      id: a.id,
      name: a.name,
      section: a.section,
      pence: a.amounts[i],
      option: columns[i].option,
    }));
  columns.forEach((_, i) => {
    if (netProfit(pick(i)) !== profit[i]) throw wrong(`${part}: the sum is not its net profit`);
  });
  if (!split) return pick(0);
  const parts = columns.flatMap((c, i) => (c.total ? [] : pick(i)));
  const totalAt = columns.findIndex((c) => c.total);
  if (totalAt >= 0)
    for (const a of accounts) {
      const sum = parts.filter((p) => p.id === a.id).reduce((s, p) => s + p.pence, BigInt(0));
      if (sum !== a.amounts[totalAt]) throw wrong(`${part}: the parts of an account`);
    }
  return parts;
}

const PAGE = 500;
const MOST_PAGES = 20;

/**
 * The closing balance of each account; none: the report doesn't say. Xero's documentation has no example of this report
 * [A: its headings are to be confirmed with Xero's demo company], so anything else than one "Closing Balance" is refused.
 */
export function readBankSummary(body: unknown): Map<string, bigint | null> {
  const part = "bank summary";
  const [report, ...more] = list(isObject(body) ? body.Reports : null, part);
  if (!report || more.length > 0 || report.ReportID !== "BankSummary") throw wrong(part);
  const rows = list(report.Rows, part);
  const header = rows.find((r) => r.RowType === "Header");
  const names = header ? cells(header, part).map((c) => value(c).toLowerCase()) : [];
  const at = names.indexOf("closing balance");
  if (at < 1 || names.lastIndexOf("closing balance") !== at) throw wrong(`${part}: heading`);
  const closing = new Map<string, bigint | null>();
  for (const section of rows.filter((r) => r.RowType === "Section"))
    for (const row of list(section.Rows ?? [], part)) {
      if (row.RowType !== "Row") continue;
      const cs = cells(row, part);
      const id = list(cs[0]?.Attributes ?? [], part).find((a) =>
        ["account", "accountid"].includes(String(a.Id).toLowerCase()),
      )?.Value;
      if (id === undefined) continue;
      const account = text(id, part);
      if (cs.length !== names.length || closing.has(account)) throw wrong(`${part}: a row`);
      closing.set(account, value(cs[at]) === "" ? null : penceFromText(value(cs[at])));
    }
  return closing;
}

// amounts come as numbers or as text; a number is taken as it is written, never calculated with
const penceOf = (v: unknown) => penceFromText(typeof v === "number" ? String(v) : v);
const dayOf = (iso: unknown, old: unknown, part: string) =>
  typeof iso === "string" && /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10) : day(old, part);

const STATUS: Record<string, There["status"]> = {
  DRAFT: "draft",
  SUBMITTED: "submitted",
  AUTHORISED: "approved",
  PAID: "paid",
  VOIDED: "voided",
  DELETED: "deleted",
};

/** A short mark of a text: it says whether two are the same, and not what was in it. */
function printOf(content: string): string {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (let i = 0; i < content.length; i++) {
    const c = content.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  return `${(a >>> 0).toString(16).padStart(8, "0")}${(b >>> 0).toString(16).padStart(8, "0")}`;
}

/** Unlike a bill that is only counted, one that can't be read is an error: where it is looked for, "not there" would be a guess. */
function readThere(b: Json, credit: boolean): There {
  const part = credit ? "a credit note" : "a bill";
  const status = typeof b.Status === "string" ? STATUS[b.Status] : undefined;
  const billDate = dayOf(b.DateString, b.Date, part);
  if (!status) throw wrong(part);
  const contact = isObject(b.Contact) ? b.Contact : {};
  const lines = list(b.LineItems ?? [], part);
  const number = credit ? b.CreditNoteNumber : b.InvoiceNumber;
  const dueDate = credit ? null : dayOf(b.DueDateString, b.DueDate, part);
  const words = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);
  const total = penceOf(b.Total);
  const payments = list(b.Payments ?? [], part).flatMap((p) => {
    if (p.Status === "DELETED") return [];
    const on = dayOf(p.DateString, p.Date, part);
    if (!on) throw wrong(`${part}: a payment`);
    return [{ id: text(p.PaymentID, part), on, pence: penceOf(p.Amount) }];
  });
  const paid = payments.reduce((sum, p) => sum + p.pence, BigInt(0));
  // a credit note says only what is left of it
  const owed = penceOf((credit ? b.RemainingCredit : b.AmountDue) ?? (b.Total as unknown));
  return {
    id: text(credit ? b.CreditNoteID : b.InvoiceID, part),
    credit,
    status,
    contact: words(contact.ContactID),
    supplier: words(contact.Name) ?? "",
    number: words(number),
    billDate,
    dueDate,
    total,
    vat: penceOf(b.TotalTax ?? 0),
    owed,
    paid: credit ? paid : penceOf(b.AmountPaid ?? 0),
    credited: credit ? BigInt(0) : penceOf(b.AmountCredited ?? 0),
    currency: words(b.CurrencyCode) ?? "GBP",
    accounts: [...new Set(lines.map((l) => words(l.AccountID ?? l.AccountId)))],
    text: lines.flatMap((l) => words(l.Description) ?? []),
    print: printOf(
      JSON.stringify([
        words(contact.ContactID),
        words(number),
        words(b.CurrencyCode) ?? "GBP",
        billDate,
        dueDate,
        total.toString(),
        penceOf(b.TotalTax ?? 0).toString(),
        lines.map((l) => [
          words(l.Description),
          words(l.AccountID ?? l.AccountId) ?? words(l.AccountCode),
          String(l.UnitAmount ?? ""),
          words(l.TaxType),
          list(l.Tracking ?? [], part).map((t) => words(t.Option)),
        ]),
      ]),
    ),
    payments,
  };
}

/** Pounds as JSON writes them: 1234.5. Exact for anything that a bill can be. */
function poundsOf(pence: bigint): number {
  const size = pence < BigInt(0) ? -pence : pence;
  return Number(
    `${pence < BigInt(0) ? "-" : ""}${size / BigInt(100)}.${String(size % BigInt(100)).padStart(2, "0")}`,
  );
}
function draftBody(d: Draft): Json {
  return {
    Type: d.credit ? "ACCPAYCREDIT" : "ACCPAY",
    Status: "DRAFT",
    Contact: d.contact.id ? { ContactID: d.contact.id } : { Name: d.contact.name },
    ...(d.number ? { [d.credit ? "CreditNoteNumber" : "InvoiceNumber"]: d.number } : {}),
    Date: d.billDate,
    ...(d.dueDate ? { DueDate: d.dueDate } : {}),
    ...(d.url ? { Url: d.url } : {}),
    CurrencyCode: "GBP",
    LineAmountTypes: "Exclusive",
    LineItems: d.lines.map((l) => ({
      Description: l.text,
      Quantity: 1,
      UnitAmount: poundsOf(l.net),
      ...(l.account.code ? { AccountCode: l.account.code } : { AccountID: l.account.id }),
      TaxType: l.tax,
      ...(l.option
        ? {
            Tracking: [{ TrackingCategoryID: l.option.split, TrackingOptionID: l.option.option }],
          }
        : {}),
    })),
  };
}

/** Null: it can't be used. One such bill never keeps the others away. */
function readBill(b: Json): Bill | null {
  const part = "bills";
  const pence = penceOf;
  const dated = (iso: unknown, old: unknown) => dayOf(iso, old, part);
  try {
    const billDate = dated(b.DateString, b.Date);
    if (!billDate || (b.CurrencyCode ?? "GBP") !== "GBP") return null;
    const withVat = b.LineAmountTypes === "Inclusive";
    return {
      id: text(b.InvoiceID, part),
      supplier: text(isObject(b.Contact) ? b.Contact.Name : null, part).trim(),
      number: typeof b.InvoiceNumber === "string" ? b.InvoiceNumber.trim() || null : null,
      billDate,
      dueDate: dated(b.DueDateString, b.DueDate),
      total: pence(b.Total),
      vat: pence(b.TotalTax ?? 0),
      owed: pence(b.AmountDue),
      paid: pence(b.AmountPaid ?? 0),
      lines: list(b.LineItems ?? [], part).flatMap((l) => {
        const account = l.AccountID ?? l.AccountId;
        if (typeof account !== "string" || l.LineAmount === undefined) return [];
        const net = pence(l.LineAmount) - (withVat ? pence(l.TaxAmount ?? 0) : BigInt(0));
        return [{ account, pence: net }];
      }),
      payments: list(b.Payments ?? [], part).flatMap((p) => {
        // as for a bill that was sent: what was taken back there never left the bank
        const on = p.Status === "DELETED" ? null : dated(p.DateString, p.Date);
        return on ? [{ on, pence: pence(p.Amount) }] : [];
      }),
    };
  } catch (e) {
    if (e instanceof IntegrationError) return null;
    throw e;
  }
}
