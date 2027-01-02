// Reading the months of one company. The database says which, and decides what becomes of them (fin_link_save_read); this asks
// the accounting software. Nothing here is logged, and an error names a part and never what was in it.
import { IntegrationError } from "../../../../src/core/integrations/errors.ts";
import {
  netProfit,
  packKeys,
  type AccountAmount,
  type AccountsProvider,
  type Split,
} from "../../../../src/core/integrations/accounts/provider.ts";
import { withKeys, type KeyStore } from "../../../../src/core/integrations/accounts/session.ts";

/** public.fin_link_claim(). months: YYYY-MM, the most needed first. split: the category of a split. */
export type Claimed = { link: string; provider: string; split: string | null; months: string[] };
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
  sleep?: (ms: number) => Promise<void>;
};

/** null: every month was asked for. Otherwise why it stopped; what was read until then is kept. */
export async function readLink(
  { split: category, months, provider: key }: Claimed,
  until: number,
  { provider, store, checked, save, sleep }: ReadDeps,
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
      return split ? { split } : { problem: "split_gone" };
    },
    sleep,
  );
  if ("lost" in first) {
    await store.lost(first.lost ?? null);
    return "sign_in_again";
  }
  if (first.problem) return first.problem;
  const split: Split | undefined = first.split;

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
    if (answer === "gone") return null;
  }
  return null;
}
