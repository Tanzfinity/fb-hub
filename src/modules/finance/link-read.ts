// What was read from a company's accounting software, as the pages see it (public.fin_link_waiting, fin_link_read_accounts),
// and what they send back (fin_use_read). Pure. Amounts are whole pence and what they do to the profit: a cost is negative.
import type { AccountsProviderKey, Section } from "@/core/integrations/accounts/provider";
import type { Links } from "./links";
import type { Area } from "./statement";
import { matchOf, suggest, type Match, type MatchLine } from "./import/match";

/**
 * same: what counts is what was read. left_out: that too, but accounts are matched "left out", so less counts than was read.
 * closed: the property was closed before, or is no longer there. ends: the accounts in use have no successor.
 */
export type PartState = "new" | "replaces" | "same" | "left_out" | "ends" | "locked" | "closed";
export type ReadPart = {
  /** null: the business. */
  location: string | null;
  /** "Whole company, not split": added to the properties, not instead of them. */
  part: boolean;
  state: PartState;
  accounts: number;
  not_matched: number;
  /** null: no accounts here. Missing, never £0. */
  pence: number | null;
  /** How many of them are matched "left out", and what these would do to the profit. 0 and 0: none. */
  left_out: number;
  left_out_pence: number;
  /** Accounts that count there now; null with now_pence: a month that was closed on Taventra Hub's own figures. */
  now_source: "file" | "link" | null;
  now_pence: number | null;
  now_people: number | null;
  /** What using them would change: pence without what is left out, less now_pence. */
  difference_pence: number | null;
};
export type ReadMonth = {
  read: string;
  month: string;
  read_at: string | null;
  changed_at: string | null;
  seen: string;
  own_pence: number | null;
  /** Of the last try. What was read before it stays, and can't be used until a reading is whole again. */
  problem: "does_not_add_up" | "unreadable" | null;
  difference_pence: number | null;
  /** Why this month can't be used, in words; what blocks the link blocks each month too. */
  blocked: string | null;
  /** left_out: all of it is used, and accounts are left out of it. */
  state: "waiting" | "same" | "left_out" | "locked" | "empty" | "not_read";
  parts: ReadPart[];
};
export type LinkReading = {
  link: string;
  company: string;
  company_name: string;
  provider: AccountsProviderKey;
  external_name: string;
  status: "connected" | "sign_in_again";
  use_figures: "ask" | "open_months";
  /** A person has used figures since the split was chosen. */
  used: boolean;
  read_at: string | null;
  reading: boolean;
  read_again_at: string | null;
  /** stopped: switched off or ended while it was read. busy: it goes on with the months that are left. */
  problem:
    | "busy"
    | "failed"
    | "not_set_up"
    | "split_gone"
    | "currency"
    | "sign_in_again"
    | "stopped"
    | null;
  /** Why nothing of it can be used as it is split, in words. */
  blocked: string | null;
  /** Which switch is off (private.fin_link_off): nothing is read until it is on, and nobody can ask for it. */
  off: Links["off"];
  split: {
    id: string;
    name: string;
    /** location null: that property is no longer there, and the link is blocked. */
    options: { id: string; name: string; location: string | null }[];
  } | null;
  /** The one property that has all accounts. A name without it: that property is no longer there. */
  all_at: string | null;
  all_at_name: string | null;
  /** Missing for a person who can't see pay: accounts can hold wages. */
  months?: ReadMonth[];
};
export type Waiting = { hidden: boolean; links: LinkReading[] };

export type ReadAccount = {
  location_id: string | null;
  account_key: string;
  name: string;
  section: string;
  amount_pence: number;
  line: string | null;
  area: string | null;
};

/** The heading as match.ts knows it from files. */
const HEADING: Record<Section, string> = {
  income: "Income",
  cost_of_sales: "Cost of sales",
  other_income: "Other income",
  expenses: "Expenses",
};

/** One account at one place: the same account can be at several, and each has its own match. */
export const choiceKey = (location: string | null, key: string) => `${location ?? ""}/${key}`;
export type ReadChoices = Record<string, Match | null>;

/** What each account starts with: its saved match, else a suggestion on a line that this person can use there. */
export function startingMatches(
  accounts: ReadAccount[],
  lines: (location: string | null) => readonly string[],
): ReadChoices {
  return Object.fromEntries(
    accounts.map((a) => {
      const key = choiceKey(a.location_id, a.account_key);
      if (a.line) return [key, matchOf(a.line as MatchLine, (a.area ?? "shared") as Area)];
      const guess = suggest({ name: a.name, heading: HEADING[a.section as Section] ?? null });
      const ok = guess && (guess.line === "left_out" || lines(a.location_id).includes(guess.line));
      return [key, ok ? guess : null];
    }),
  );
}

/** Only what differs from the saved matches, as fin_use_read takes it. */
export function matchesToSave(accounts: ReadAccount[], choices: ReadChoices) {
  return accounts.flatMap((a) => {
    const c = choices[choiceKey(a.location_id, a.account_key)];
    if (c === undefined) return [];
    if ((c?.line ?? null) === a.line && (c === null || c.line === "left_out" || c.area === a.area))
      return [];
    return [
      { location: a.location_id, key: a.account_key, line: c?.line ?? null, area: c?.area ?? null },
    ];
  });
}

/** People behind the wages of a place, as fin_use_read takes them; a place that is left out keeps what it had, if it may. */
export const peopleToSave = (people: { location: string | null; people: number | null }[]) =>
  Object.fromEntries(people.map((p) => [p.location ?? "business", p.people]));

/** Whether a person can use this month now. The database asks again. */
export const canUse = (l: LinkReading, m: ReadMonth) =>
  l.blocked === null &&
  m.blocked === null &&
  m.problem === null &&
  m.state === "waiting" &&
  !m.parts.some((p) => p.state === "closed");

/** After this many days without a reading the page says "Out of date". */
export const OLD_AFTER_DAYS = 3;
export const isOld = (readAt: string | null, now: Date) =>
  readAt === null || now.getTime() - Date.parse(readAt) > OLD_AFTER_DAYS * 86_400_000;
