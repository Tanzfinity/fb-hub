import "server-only";
import type { Split } from "@/core/integrations/accounts/provider";
import type { Supabase } from "@/core/server-action";
import { getLogger } from "@/lib/log";

export type AccountsAnswer = {
  error?: string;
  message?: string;
  url?: string;
  slug?: string;
  start?: string;
  left?: number;
  told?: boolean;
  /** What the accounts can be split by. */
  splits?: Split[];
  /** Read to the end. What was read is asked of the database. */
  read?: boolean;
  /** Every bill was tried. What became of each is asked of the database. */
  sent?: boolean;
};

/**
 * The Edge Function fin-accounts, with this person's own session. It holds the keys, this app never does. Null: it could
 * not be reached (or is not put live). Only the kind of failure is logged, never what was sent or answered.
 */
export async function callAccounts(
  supabase: Supabase,
  body: {
    action: "start" | "return" | "check" | "tell_ended" | "splits" | "read" | "send";
  } & Record<string, unknown>,
  /** Xero is asked several things in a row after signing in. */
  timeout = 30_000,
): Promise<AccountsAnswer | null> {
  try {
    const { data, error } = await supabase.functions.invoke("fin-accounts", { body, timeout });
    if (!error && typeof data === "object" && data !== null) return data as AccountsAnswer;
    getLogger().warn("finance.accounts_call", { step: body.action, kind: error?.name ?? "shape" });
  } catch (e) {
    getLogger().warn("finance.accounts_call", {
      step: body.action,
      kind: e instanceof Error ? e.name : "unknown",
    });
  }
  return null;
}
