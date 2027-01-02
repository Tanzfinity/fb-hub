// A company's accounting software, as the pages see it (public.fin_links). Never a key, never an amount.
import type { AccountsProviderKey } from "@/core/integrations/accounts/provider";

export const LINKS_PATH = "/finance/setup/accounts";

/** The answer of an action when somebody changed the same thing after the page was opened. See components/fresh-form.tsx. */
export const PAGE_IS_OLD = "page_is_old";

export type CompanyLink = {
  id: string;
  provider: AccountsProviderKey;
  external_name: string;
  status: "connected" | "sign_in_again";
  connected_at: string;
  connected_by: string | null;
  checked_at: string | null;
  lost_at: string | null;
  checks_left: number;
  /** Goes with every change of the choices, so that an old page changes nothing. */
  seen: string;
  /** Bank balances are read there, instead of typed here. */
  reads_bank: boolean;
  bills_in: "taventra" | "provider";
  /** The day from which bills are kept there; null: they are kept here. */
  bills_from: string | null;
  /** Switched on, but not allowed when somebody signed in. */
  sign_in_for: ("bank" | "bills" | "send")[];
  bank_read_at: string | null;
  bank_problem: "unreadable" | "permission" | null;
  bills_read_at: string | null;
  bills_problem: "unreadable" | "permission" | null;
  /** Approved bills go there as drafts, from this day on. */
  can_send: boolean;
  send_from: string | null;
  send_problem:
    | "busy"
    | "failed"
    | "not_set_up"
    | "sign_in_again"
    | "stopped"
    | "permission"
    | "currency"
    | null;
  /** Some went: they are read each night, also when sending is off. */
  has_sent: boolean;
  sent_read_at: string | null;
  sent_problem: "unreadable" | "permission" | null;
};
/** Which switch is off (private.fin_link_off). */
export const SWITCHES = [
  "platform",
  "provider",
  "practice",
  "closed",
  "module",
  "business",
] as const;
export type Links = {
  provider: AccountsProviderKey;
  off: (typeof SWITCHES)[number] | null;
  may_manage: boolean;
  shared_demo: boolean;
  /** The business's own switch; null: nothing has been connected yet. */
  switched_on: boolean | null;
  companies: { id: string; name: string; archived: boolean; link: CompanyLink | null }[];
};
export type Found = {
  company: string;
  provider: AccountsProviderKey;
  organisations: { id: string; name: string; currency: string | null }[];
};
/** "chosen": this sign-in has led to a connection, so there is nothing to ask or to warn about. */
export type FoundNow = Found | "chosen" | "over";

/** Nothing to see yet: it can't be connected, and nobody has. The page is then left out of the menus. */
export const nothingYet = (l: Links) =>
  l.off !== null && l.off !== "business" && !l.companies.some((c) => c.link);

/** Why a sign-in did not end in a connection. Anything else in the address says "failed". */
export const PROBLEMS = [
  "over",
  "cancelled",
  "none",
  "not_set_up",
  "busy",
  "failed",
  ...SWITCHES,
] as const;
export type Problem = (typeof PROBLEMS)[number];
export const problemIn = (v: unknown): Problem | null =>
  v === undefined ? null : (PROBLEMS as readonly unknown[]).includes(v) ? (v as Problem) : "failed";

/** Shown on the home page, when coming back from the sign-in page leads to no business. */
export const HOME_NOTICES = ["accounts_unknown", "accounts_unreachable"] as const;
export type HomeNotice = (typeof HOME_NOTICES)[number];
export const homeNoticeIn = (v: unknown): HomeNotice | null =>
  HOME_NOTICES.find((n) => n === v) ?? null;
const home = (notice: HomeNotice) => `/app?notice=${notice}`;
export const UNKNOWN_SIGN_IN = home("accounts_unknown");

const SLUG = /^[a-z0-9][a-z0-9-]{0,62}$/;
const ID = /^[0-9a-f-]{36}$/;
export const isState = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9a-f]{64}$/.test(v);

/** Where somebody lands after the sign-in page: always a page of ours, whatever the answer holds. */
export function afterSignIn(
  answer: { slug?: unknown; start?: unknown; error?: unknown } | null,
): string {
  if (answer === null) return home("accounts_unreachable");
  if (typeof answer.slug !== "string" || !SLUG.test(answer.slug)) return UNKNOWN_SIGN_IN;
  const page = `/app/${answer.slug}${LINKS_PATH}`;
  return typeof answer.start === "string" && ID.test(answer.start)
    ? `${page}?start=${answer.start}`
    : `${page}?problem=${problemIn(answer.error) ?? "failed"}`;
}

/** The only two pages a person is sent to for signing in: Xero's own, and our practice page. */
export function isSignInPage(url: unknown, slug: string): url is string {
  return (
    typeof url === "string" &&
    (url.startsWith("https://login.xero.com/identity/connect/authorize?") ||
      url.startsWith(`/app/${slug}${LINKS_PATH}/practice?`))
  );
}
