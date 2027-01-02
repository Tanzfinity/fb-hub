// Reading the months of one company. The database says which, and decides what becomes of them (fin_link_save_read); this asks
// the accounting software. Nothing here is logged, and an error names a part and never what was in it.
import { IntegrationError } from "../../../../src/core/integrations/errors.ts";
import {
  netProfit,
  packKeys,
  type AccountAmount,
  type AccountsProvider,
  type BankBalance,
  type Bill,
  type Split,
} from "../../../../src/core/integrations/accounts/provider.ts";
import { withKeys, type KeyStore } from "../../../../src/core/integrations/accounts/session.ts";
import { toThere } from "./send.ts";

/**
 * public.fin_link_claim(). months: YYYY-MM, the most needed first. split: the category of a split. bank_day: read the balances
 * at the end of this day; bills_from: bills are kept there from this day. Both null unless they are switched on and allowed.
 * After a reading that did not get to its end: only what is left, which can be nothing. options: the parts of the split that
 * belong to a property.
 */
export type Claimed = {
  link: string;
  provider: string;
  split: string | null;
  options: string[];
  months: string[];
  bank_day: string | null;
  bills_from: string | null;
  paid_from: string;
  /** Bills that were sent from here and are not finished there; since: all that changed after it is asked for as well. */
  sent?: { bills: string[]; credits: string[]; since: string | null; asked_at: string } | null;
};
/** One that is no longer there: {"status": "deleted"} and nothing else. */
export type SentRow = ReturnType<typeof toThere> | { id: string; status: "deleted" };
/** Pence as text: a number of JavaScript would round what is very large. */
export type ReadRow = Omit<AccountAmount, "pence"> & { pence: string };

export const toRows = (rows: AccountAmount[]): ReadRow[] =>
  rows.map(({ id, name, section, option, pence }) => ({
    id,
    name,
    section,
    option,
    pence: pence.toString(),
  }));

const toAccounts = (rows: BankBalance[]) =>
  rows.map(({ id, name, pence }) => ({ id, name, pence: pence?.toString() ?? null }));
const toBills = (rows: Bill[]) =>
  rows.map((b) => ({
    id: b.id,
    supplier: b.supplier,
    number: b.number,
    bill_date: b.billDate,
    due_date: b.dueDate,
    total_pence: b.total.toString(),
    vat_pence: b.vat.toString(),
    owed_pence: b.owed.toString(),
    paid_pence: b.paid.toString(),
    lines: b.lines.map((l) => ({ account: l.account, pence: l.pence.toString() })),
    payments: b.payments.map((p) => ({ on: p.on, pence: p.pence.toString() })),
  }));
export type Problem = "unreadable" | "permission";

export type ReadDeps = {
  provider: AccountsProvider;
  store: KeyStore;
  checked: (name: string) => Promise<unknown>;
  /** "gone": stop, the link ended or its split changed. */
  save: (
    month: string,
    rows: ReadRow[] | null,
    own: string | null,
    unreadable: boolean,
  ) => Promise<string>;
  /** As save: "gone" stops. Nothing but the problem when there is one; what was there stays. */
  saveBank: (rows: ReturnType<typeof toAccounts> | null, why: Problem | null) => Promise<string>;
  saveBills: (
    rows: ReturnType<typeof toBills> | null,
    skipped: number,
    why: Problem | null,
  ) => Promise<string>;
  saveSent: (rows: SentRow[] | null, askedAt: string, why: Problem | null) => Promise<string>;
  sleep?: (ms: number) => Promise<void>;
};

/** null: every month was asked for. "stopped": the database said "gone". Otherwise why it stopped; what was read until then is kept. */
export async function readLink(
  {
    split: category,
    options,
    months,
    provider: key,
    bank_day,
    bills_from,
    paid_from,
    sent,
  }: Claimed,
  until: number,
  { provider, store, checked, save, saveBank, saveBills, saveSent, sleep }: ReadDeps,
): Promise<string | null> {
  const first = await withKeys(
    provider,
    store,
    async (keys, org) => {
      const there = await provider.organisation(keys, org);
      if (!there) return { lost: key === "mock_xero" ? null : packKeys(keys) };
      await checked(there.name);
      if (there.currency !== "GBP") return { problem: "currency" };
      if (category === null) return { split: undefined };
      const split = (await provider.splits(keys, org, true)).find((s) => s.id === category);
      // also when a part of it was merged into another or deleted: its figures would silently count as "not split"
      return split && options.every((id) => split.options.some((o) => o.id === id))
        ? { split }
        : { problem: "split_gone" };
    },
    sleep,
  );
  if ("lost" in first) {
    await store.lost(first.lost ?? null);
    return "sign_in_again";
  }
  if (first.problem) return first.problem;
  const split: Split | undefined = first.split;

  // the cash flow of today first: the months change little from one night to the next
  const money: (() => Promise<string>)[] = [];
  if (sent)
    money.push(() =>
      withKeys(
        provider,
        store,
        async (k, org): Promise<SentRow[]> => {
          const found = await provider.sent(k, org, sent);
          const rows: SentRow[] = found.map(toThere);
          // one that was asked for and is not in the answer: only asking for itself says that it is gone
          for (const credit of [false, true])
            for (const id of credit ? sent.credits : sent.bills)
              if (!found.some((f) => f.id === id)) {
                try {
                  const there = await provider.one(k, org, { id, credit });
                  rows.push(there ? toThere(there) : { id, status: "deleted" });
                } catch (e) {
                  // this one can't be read: it stays as it was last read, and the others go on
                  if (!(e instanceof IntegrationError) || e.code !== "validation") throw e;
                }
              }
          return rows;
        },
        sleep,
      ).then(
        (rows) => saveSent(rows, sent.asked_at, null),
        (e) => saveSent(null, sent.asked_at, whyNot(e)),
      ),
    );
  if (bills_from)
    money.push(() =>
      withKeys(
        provider,
        store,
        (k, org) => provider.bills(k, org, bills_from, paid_from),
        sleep,
      ).then(
        ({ bills, skipped }) => saveBills(toBills(bills), skipped, null),
        (e) => saveBills(null, 0, whyNot(e)),
      ),
    );
  if (bank_day)
    money.push(() =>
      withKeys(provider, store, (k, org) => provider.bankBalances(k, org, bank_day), sleep).then(
        (rows) => saveBank(toAccounts(rows), null),
        (e) => saveBank(null, whyNot(e)),
      ),
    );
  for (const read of money) {
    if (Date.now() >= until) return "busy";
    if ((await read()) === "gone") return "stopped";
  }

  for (const month of months) {
    if (Date.now() >= until) return "busy";
    let answer: string;
    try {
      const { rows, own } = await withKeys(
        provider,
        store,
        async (keys, org) => {
          const whole = await provider.profitAndLoss(keys, org, month);
          return {
            // its own net profit is asked for without the split, so the parts are held against something else than themselves
            own: netProfit(whole),
            rows: split ? await provider.profitAndLoss(keys, org, month, split) : whole,
          };
        },
        sleep,
      );
      answer = await save(month, toRows(rows), own.toString(), false);
    } catch (e) {
      // one month that can't be understood doesn't keep the others away
      if (!(e instanceof IntegrationError && e.code === "validation")) throw e;
      answer = await save(month, null, null, true);
    }
    if (answer === "gone") return "stopped";
  }
  return null;
}

/** One kind of thing that is not allowed or not understood doesn't keep the others away; anything else ends the reading. */
function whyNot(e: unknown): Problem {
  if (e instanceof IntegrationError && e.code === "validation") return "unreadable";
  if (e instanceof IntegrationError && e.code === "config") return "permission";
  throw e;
}
