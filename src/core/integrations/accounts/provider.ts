// What Finance asks of accounting software. Pure: nothing here calls anything; the Edge Function fin-accounts brings the
// network, the keys and the clock. Plan: docs/superpowers/plans/2026-12-31-finance-part-5-xero.md, task 2.
import { IntegrationError } from "../errors.ts";
import type { Transport } from "../types.ts";

export const ACCOUNTS_PROVIDERS = ["xero", "mock_xero"] as const;
export type AccountsProviderKey = (typeof ACCOUNTS_PROVIDERS)[number];

/** What works today. A screen offers nothing that is not in this list. */
export const PARTS = ["connect", "figures", "bank", "bills", "send"] as const;
export type Part = (typeof PARTS)[number];
export const BUILT: readonly Part[] = ["connect"];
export const isBuilt = (part: Part) => BUILT.includes(part);

/** The choices of one link that need a permission of their own (private.fin_links). */
export type LinkOptions = {
  can_send: boolean;
  reads_bank: boolean;
  bills_in: "taventra" | "provider";
};
export const FIRST_OPTIONS: LinkOptions = {
  can_send: false,
  reads_bank: false,
  bills_in: "taventra",
};

/** Narrow permissions only, and only for what is switched on. */
export function scopesFor(o: LinkOptions): string[] {
  return [
    "offline_access",
    "accounting.settings.read",
    "accounting.reports.profitandloss.read",
    ...(o.reads_bank ? ["accounting.reports.balancesheet.read"] : []),
    ...(o.bills_in === "provider" && !o.can_send
      ? ["accounting.invoices.read", "accounting.contacts.read"]
      : []),
    ...(o.can_send ? ["accounting.invoices", "accounting.contacts", "accounting.attachments"] : []),
  ];
}

/** access is used for a call, refresh only to renew. Never logged, never in an error. */
export type Keys = { access: string; refresh: string; expiresAt: string };

/** What the Vault holds: one text, so that "which key was refused?" is one comparison. */
export const packKeys = (k: Keys) =>
  JSON.stringify({ access: k.access, refresh: k.refresh, expiresAt: k.expiresAt });
export function unpackKeys(text: string): Keys {
  try {
    const k = JSON.parse(text);
    if ([k.access, k.refresh, k.expiresAt].every((v) => typeof v === "string" && v !== ""))
      return { access: k.access, refresh: k.refresh, expiresAt: k.expiresAt };
  } catch {
    // said below, without what was in it
  }
  throw new IntegrationError("config", "the stored key can't be read");
}

export type Organisation = {
  id: string;
  name: string;
  /** ISO code. Taventra Hub joins pounds only; the database refuses the others. */
  currency: string;
  /** The last day that is locked there, YYYY-MM-DD. */
  lockedTo: string | null;
};
export type Split = { id: string; name: string; options: { id: string; name: string }[] };

export const SECTIONS = ["income", "cost_of_sales", "other_income", "expenses"] as const;
export type Section = (typeof SECTIONS)[number];
export type AccountAmount = {
  id: string;
  name: string;
  section: Section;
  /** As the report shows it: a cost is positive in its section. */
  pence: bigint;
  /** The option of the split; null: not split, or an amount that has no option there. */
  option: string | null;
};

export type ProviderDeps = {
  transport: Transport;
  clientId: string;
  clientSecret: string;
  /** The one fixed address that the sign-in page sends people back to. */
  returnUrl: string;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** The longest wait, in seconds, that "too many calls" may cost. Longer: give up and say so. */
  mostWait?: number;
};

export interface AccountsProvider {
  key: AccountsProviderKey;
  signInUrl(state: string, scopes: string[]): string;
  exchange(code: string): Promise<Keys>;
  renew(keys: Keys): Promise<Keys>;
  /** Everything this sign-in may open. */
  organisations(keys: Keys): Promise<Organisation[]>;
  /** One of them; null: it is no longer joined to Taventra Hub over there. */
  organisation(keys: Keys, org: string): Promise<Organisation | null>;
  /** archived: also what is no longer used. A month of last year can hold amounts on it, so a reading asks for all. */
  splits(keys: Keys, org: string, archived?: boolean): Promise<Split[]>;
  /** month: YYYY-MM. Each account once (once for each option with a split), and the sum is the report's own net profit. */
  profitAndLoss(keys: Keys, org: string, month: string, split?: Split): Promise<AccountAmount[]>;
  /** Ends this organisation only: another company may have come in with the same sign-in. */
  disconnect(keys: Keys, org: string): Promise<void>;
  // Stage 5B adds bankBalances and bills, 5C findBill and sendBill; each joins BUILT when it works.
}

/** What the accounts add up to, as the software itself counts it. */
export const netProfit = (rows: AccountAmount[]): bigint =>
  rows.reduce(
    (sum, r) =>
      r.section === "income" || r.section === "other_income" ? sum + r.pence : sum - r.pence,
    BigInt(0),
  );

/** Whole pence from the text of a number, never through a floating-point value. Anything else is refused, not rounded. */
export function penceFromText(text: unknown): bigint {
  const m = typeof text === "string" && /^(-?)(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!m) throw new IntegrationError("validation", "an amount is not in pounds and pence");
  const pence = BigInt(m[2].replaceAll(",", "") + (m[3] ?? "").padEnd(2, "0"));
  return m[1] ? -pence : pence;
}
