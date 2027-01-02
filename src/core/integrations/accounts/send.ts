// What becomes a draft in the accounting software, and when a bill is already there. Pure: no network, no clock, no keys.
// Nothing is rounded or guessed: what can't be sent exactly stops with a reason, or asks a person.
// Plan: docs/superpowers/plans/2026-12-31-finance-part-5-xero.md, tasks 7 and 8.

/** A bill or credit note as it is in the accounting software. */
export type There = {
  id: string;
  credit: boolean;
  status: "draft" | "submitted" | "approved" | "paid" | "voided" | "deleted";
  contact: string | null;
  supplier: string;
  number: string | null;
  /** null: somebody began it there and gave it no day yet. */
  billDate: string | null;
  dueDate: string | null;
  total: bigint;
  vat: bigint;
  owed: bigint;
  paid: bigint;
  /** What a credit note took off. */
  credited: bigint;
  /** Amounts are in this one. Only GBP can be the same as a bill here. */
  currency: string;
  /** null among them: a line without an account. */
  accounts: (string | null)[];
  text: string[];
  /** The same as long as nobody changed what it says. */
  print: string;
  payments: { id: string; on: string; pence: bigint }[];
};

export type Named = { id: string; name: string };
/** What the organisation has, asked once for a round of sending. */
export type SendFacts = {
  lockedTo: string | null;
  shortCode: string | null;
  accounts: {
    id: string;
    code: string | null;
    name: string;
    tax: string | null;
    active: boolean;
  }[];
  rounding: string | null;
  rates: { type: string; percent: number; active: boolean }[];
};

/** A bill of Taventra Hub with what is known about sending it. Supplier, number, dates, amounts; never the note or a person. */
export type SendBill = {
  /** Ours, on every bill: it finds one again when an answer was lost. */
  mark: string;
  credit: boolean;
  capital: boolean;
  supplier: string;
  /** undefined: nobody has said yet; null: a person said it is a new one. */
  contact: string | null | undefined;
  number: string | null;
  billDate: string;
  dueDate: string | null;
  net: bigint;
  vat: bigint;
  url: string | null;
  /** Accounts matched to this cost for this property; maybe: to this cost, for another property or part of the business. */
  accounts: { sure: string[]; maybe: string[] };
  /** What a person chose before. */
  account: string | null;
  split: string | null;
  options: Named[];
  option: string | null;
  /** For the whole business: no part of the split. */
  whole: boolean;
  /** A person agreed to the two parts. */
  mixedVat: boolean;
  /** The kind of "no VAT" that a person chose, for each account. */
  noVat: Record<string, string>;
  /** Those there that a person said are another bill. */
  notSame: string[];
};

export type DraftLine = {
  text: string;
  account: { id: string; code: string | null };
  net: bigint;
  tax: string;
  option: { split: string; option: string } | null;
};
export type Draft = {
  credit: boolean;
  contact: { id: string | null; name: string };
  number: string | null;
  billDate: string;
  dueDate: string | null;
  url: string | null;
  lines: DraftLine[];
  /** What the other side has to answer, to the penny. */
  net: bigint;
  vat: bigint;
  total: bigint;
};
export const STOPS = [
  "locked",
  "capital",
  "number",
  "vat_too_much",
  "vat_rate",
  "rounding",
  "mixed_vat",
  "no_vat",
  "account",
  "which_account",
  "which_part",
  "no_part",
  "which_supplier",
] as const;
export type Stop = (typeof STOPS)[number];
export type Prepared =
  | { draft: Draft }
  | { same: There }
  | { ask: There[] }
  | { stop: Stop; detail?: Record<string, unknown> };

const NONE = BigInt(0);
const MOST_ROUNDING = BigInt(10);
/** Xero's own sum for a line: half a penny goes up. */
export const vatOf = (net: bigint, percent: number) =>
  (net * BigInt(percent) * BigInt(2) + BigInt(100)) / BigInt(200);

export type VatParts =
  | { kind: "one"; percent: 0 | 5 | 20; rounding: bigint }
  | { kind: "two"; at20: bigint; rest: bigint }
  | { kind: "never" };
/** One rate, with at most 10p for the rounding line; else a part at 20% and a part without. */
export function vatParts(net: bigint, vat: bigint): VatParts {
  const size = (x: bigint) => (x < NONE ? -x : x);
  // no VAT is no VAT, and some is never called none, however small the bill
  const rates = vat === NONE ? ([0] as const) : ([20, 5] as const);
  const [best] = rates
    .map((percent) => ({ percent, rounding: vat - vatOf(net, percent) }))
    .sort((a, b) => (size(a.rounding) < size(b.rounding) ? -1 : 1));
  if (size(best.rounding) <= MOST_ROUNDING) return { kind: "one", ...best };
  const at20 = vat * BigInt(5);
  return at20 < net ? { kind: "two", at20, rest: net - at20 } : { kind: "never" };
}

const words = (name: string) =>
  name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replaceAll("&", " and ")
    .replace(/['’`.]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(" ")
    .filter((w) => w !== "");
const LEGAL = new Set(["ltd", "limited", "plc", "llp", "co", "company", "uk", "the", "and"]);
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
const plain = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
export function closeNames(a: string, b: string): "same" | "close" | "other" {
  if (plain(a) === plain(b)) return "same";
  const [x, y] = [a, b].map((s) => words(s).filter((w) => !LEGAL.has(w)));
  const [p, q] = [x.join(""), y.join("")];
  if (p === "" || q === "") return "other";
  if (p === q) return "close";
  const [short, long] = p.length <= q.length ? [p, q] : [q, p];
  if (short.length >= 4 && long.startsWith(short)) return "close";
  if (short.length >= 5 && distance(p, q) <= (short.length >= 9 ? 2 : 1)) return "close";
  const [few, many] = x.length <= y.length ? [x, y] : [y, x];
  return few.join("").length >= 4 && few.every((w) => many.includes(w)) ? "close" : "other";
}

export function matchSupplier(
  name: string,
  contacts: Named[],
): { id: string | null } | { close: Named[] } {
  const same = contacts.filter((c) => closeNames(name, c.name) === "same");
  if (same.length === 1) return { id: same[0].id };
  const close =
    same.length > 1 ? same : contacts.filter((c) => closeNames(name, c.name) === "close");
  return close.length > 0 ? { close: close.slice(0, 10) } : { id: null };
}

const bare = (number: string) =>
  number
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .replace(/^([a-z]*)0+(?=\d)/, "$1");
function numbers(a: string | null, b: string | null): "same" | "near" | "unknown" | "other" {
  if (a === null || b === null) return "unknown";
  if (plain(a) === plain(b)) return "same";
  const [x, y] = [bare(a), bare(b)];
  if (x === y) return "near";
  const digits = (s: string) => s.replace(/\D/g, "").replace(/^0+/, "");
  // "INV-4821" and "4821": the letters are missing on one side. INV-4821 and CN-4821 are two kinds.
  const bareOnOne = /^\d+$/.test(x) !== /^\d+$/.test(y);
  return bareOnOne && digits(x) !== "" && digits(x) === digits(y) ? "near" : "other";
}
const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

/**
 * Is it there already? Only our own mark, or the same supplier, number, day and total, is a yes. Whatever could be it is a
 * question for a person: a wrong "no" is a bill that is counted twice.
 */
export function sameBill(
  b: Pick<
    SendBill,
    "mark" | "credit" | "supplier" | "contact" | "number" | "billDate" | "net" | "vat" | "notSame"
  >,
  found: There[],
): { same: There } | { ask: There[] } | { none: true } {
  const live = found.filter(
    (t) => t.credit === b.credit && t.status !== "deleted" && t.status !== "voided",
  );
  const marked = live.filter((t) => t.text.some((line) => line.includes(b.mark)));
  if (marked.length === 1) return { same: marked[0] };
  // somebody copied it there
  if (marked.length > 1) return { ask: marked };
  const total = b.net + b.vat;
  const ask: There[] = [];
  const same: There[] = [];
  for (const t of live) {
    if (b.notSame.includes(t.id)) continue;
    const who =
      typeof b.contact === "string" && b.contact === t.contact
        ? "same"
        : closeNames(b.supplier, t.supplier);
    const number = numbers(b.number, t.number);
    const day = t.billDate === b.billDate;
    const pounds = t.currency === "GBP";
    const sum = pounds && t.total === total;
    if (who === "same" && number === "same" && day && sum) same.push(t);
    else if (who !== "other" && (number === "same" || number === "near")) ask.push(t);
    else if (
      who !== "other" &&
      number === "unknown" &&
      (day || (sum && t.billDate !== null && days(t.billDate, b.billDate) <= 7))
    )
      ask.push(t);
    else if (who !== "other" && day && sum) ask.push(t);
    else if (who === "other" && number !== "other" && day && sum) ask.push(t);
  }
  if (same.length === 1 && ask.length === 0) return { same: same[0] };
  const all = [...same, ...ask];
  return all.length > 0 ? { ask: all.slice(0, 10) } : { none: true };
}

/** The draft, or why not. found: what was looked for in the accounting software just now. */
export function prepare(b: SendBill, f: SendFacts, contacts: Named[], found: There[]): Prepared {
  // first: one that is there already needs no adding, also when its month was locked since
  const there = sameBill(b, found);
  if (!("none" in there)) return there;
  if (f.lockedTo !== null && b.billDate <= f.lockedTo)
    return { stop: "locked", detail: { to: f.lockedTo } };
  if (b.capital) return { stop: "capital" };
  if (b.number !== null && !/^[\x20-\x7e]{1,255}$/.test(b.number)) return { stop: "number" };

  const active = (id: string) => f.accounts.find((a) => a.id === id && a.active);
  const can = [...b.accounts.sure, ...b.accounts.maybe].filter(active);
  const sure = b.accounts.sure.filter(active);
  if (can.length === 0) return { stop: "account" };
  const chosen = b.account !== null && can.includes(b.account) ? b.account : null;
  const account = active(chosen ?? (sure.length === 1 ? sure[0] : ""));
  if (!account)
    return {
      stop: "which_account",
      detail: { accounts: can.map((id) => ({ id, name: active(id)!.name })) },
    };

  let option: DraftLine["option"] = null;
  if (b.split !== null && !b.whole) {
    const one = b.options.length === 1 ? b.options[0] : b.options.find((o) => o.id === b.option);
    if (b.options.length === 0) return { stop: "no_part" };
    if (!one) return { stop: "which_part", detail: { parts: b.options } };
    option = { split: b.split, option: one.id };
  }

  const parts = vatParts(b.net, b.vat);
  if (parts.kind === "never") return { stop: "vat_too_much" };
  if (parts.kind === "two" && !b.mixedVat)
    return {
      stop: "mixed_vat",
      detail: { at20: parts.at20.toString(), rest: parts.rest.toString() },
    };
  const rate = (type: string, percent: number) =>
    f.rates.some((r) => r.type === type && r.percent === percent && r.active) ? type : null;
  // reverse charge, EC and import rates are never used: they are somebody's decision in the accounting software
  const FREE = ["ZERORATEDINPUT", "EXEMPTINPUT", "NONE"].filter((t) => rate(t, 0));
  const taxFor = (percent: number): string | null =>
    percent === 20
      ? rate("INPUT2", 20)
      : percent === 5
        ? rate("RRINPUT", 5)
        : (FREE.find((t) => t === b.noVat[account.id]) ??
          FREE.find((t) => t === account.tax) ??
          null);
  const line = `${b.credit ? "Credit note" : "Bill"}${b.number ? ` ${b.number}` : ""} · Taventra Hub ${b.mark}`;
  const lines: DraftLine[] = [];
  const at = { id: account.id, code: account.code };
  for (const [net, percent] of parts.kind === "two"
    ? ([
        [parts.at20, 20],
        [parts.rest, 0],
      ] as const)
    : ([[b.net, parts.percent]] as const)) {
    const tax = taxFor(percent);
    if (!tax)
      return percent === 0 && FREE.length > 0
        ? {
            stop: "no_vat",
            detail: { account: account.id, account_name: account.name, choices: FREE },
          }
        : { stop: "vat_rate" };
    lines.push({ text: line, account: at, net, tax, option });
  }
  const rounding = parts.kind === "one" ? parts.rounding : NONE;
  if (rounding !== NONE) {
    const to = active(f.rounding ?? "");
    if (!to || !rate("NONE", 0)) return { stop: "rounding" };
    lines.push({
      text: `Rounding · Taventra Hub ${b.mark}`,
      account: { id: to.id, code: to.code },
      net: rounding,
      tax: "NONE",
      option,
    });
  }

  const supplier =
    b.contact === undefined ? matchSupplier(b.supplier, contacts) : { id: b.contact };
  if ("close" in supplier) return { stop: "which_supplier", detail: { suppliers: supplier.close } };
  return {
    draft: {
      credit: b.credit,
      contact: { id: supplier.id, name: b.supplier },
      number: b.number,
      billDate: b.billDate,
      dueDate: b.credit ? null : b.dueDate,
      url: b.credit ? null : b.url,
      lines,
      net: b.net + rounding,
      vat: b.vat - rounding,
      total: b.net + b.vat,
    },
  };
}
