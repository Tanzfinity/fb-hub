// Bills on their way to the accounting software and what happens to them there, as the pages see them (public.fin_bill_sending and
// public.fin_sends). Pure. Amounts that came from there are pence as text. Only the words and links of the screens are decided here.
import type { Stop } from "@/core/integrations/accounts/send";
import { formatPence } from "@/core/money";

export type SendReason =
  Stop | "same" | "twice" | "lost" | "figures" | "figures_left" | "refused" | "failed";
export type SendState = "none" | "waiting" | "sent" | "needs_you" | "removed";
/** Why it isn't on its way. "stopped": a switch, or the sign-in. */
export type SendBlock =
  | "void"
  | "not_approved"
  | "sent_back"
  | "company"
  | "wages"
  | "by_hand"
  | "before"
  | "elsewhere"
  | "off"
  | "stopped";
export type ThereStatus = "draft" | "submitted" | "approved" | "paid" | "voided" | "deleted";
export type Candidate = {
  id: string;
  supplier: string;
  number: string | null;
  bill_date: string | null;
  total: string;
  currency: string;
  status: ThereStatus;
};
export type SendDetail = {
  candidates?: Candidate[];
  to?: string;
  at20?: string;
  rest?: string;
  account_name?: string;
  choices?: string[];
  accounts?: { id: string; name: string }[];
  parts?: { id: string; name: string }[];
  suppliers?: { id: string; name: string }[];
};
export const PROBLEM_KINDS = [
  "removed_there",
  "void_here",
  "differs",
  "paid_there_owed_here",
  "payment_missing",
  "payment_gone",
  "not_there",
  "photos",
] as const;
export type SendProblem = {
  kind: (typeof PROBLEM_KINDS)[number];
  /** Goes with "I have looked at it": it holds for exactly these facts. */
  stamp: string;
  looked: boolean;
  /** Only somebody who sees pay is told what it is about. */
  pay: boolean;
  facts: {
    status?: ThereStatus;
    fields?: { what: Differs; here: number | string | null; there: number | string | null }[];
    pence?: number | string;
    on?: string;
    why?: PayWhy;
    payments?: { on: string; pence: number; why: string }[];
    pages?: { n: number; why: PhotoWhy }[];
  };
};
export type Differs =
  | "currency"
  | "total"
  | "vat"
  | "number"
  | "bill_date"
  | "supplier"
  | "cost"
  | "place"
  | "kind"
  | "photos";
export const PAY_WHYS = [
  "credit",
  "lowered",
  "undone",
  "not_approved",
  "account",
  "total",
  "currency",
  "before",
  "more",
  "void",
  "unknown",
] as const;
export type PayWhy = (typeof PAY_WHYS)[number];
export const PHOTO_WHYS = ["many", "big", "kind", "gone", "refused", "failed"] as const;
export type PhotoWhy = (typeof PHOTO_WHYS)[number];

export type Sending = {
  bill_id: string;
  seen: string | null;
  provider: string;
  /** The organisation there. */
  name: string | null;
  state: SendState;
  reason: SendReason | "void" | "by_hand" | null;
  block: SendBlock | null;
  sending_on: boolean;
  /** The question is about a bill that could be pay, and this person can't see pay. */
  pay: boolean;
  detail: SendDetail;
  external_id: string | null;
  short_code: string | null;
  credit: boolean;
  /** False: somebody typed it there, and it was joined. */
  ours: boolean;
  sent_at: string | null;
  approved_on: string | null;
  status: ThereStatus | null;
  read_at: string | null;
  total: string | null;
  /** Of total and paid; null: it isn't there. */
  currency: string | null;
  paid: string | null;
  paid_on: string | null;
  unread_since: string | null;
  disconnected: boolean;
  photos_waiting: number;
  photos_sent: number;
};
export type BillSending = Sending & { may: boolean; problems: SendProblem[] };
export type SendRow = Sending & {
  needs: boolean;
  supplier: string;
  number: string | null;
  bill_date: string;
  total_here: number;
  problem: SendProblem["kind"] | null;
  problem_pay: boolean;
};
export type ToSend = {
  bill_id: string;
  supplier: string;
  number: string | null;
  bill_date: string;
  total_here: number;
  credit: boolean;
};
export type Sends = {
  on: boolean;
  may: boolean;
  in_books: string[];
  unread: { since: string | null; bills: number; disconnected: boolean } | null;
  rows: SendRow[];
  counts: { draft: number; approved: number; paid: number; needs_you: number };
  not_approved: number;
  on_the_way: number;
  to_send: ToSend[];
};

/** One word for a list and for the card. */
export type SendWord =
  | "notSent"
  | "waiting"
  | "needsYou"
  | "draft"
  | "approved"
  | "paid"
  | "deleted"
  | "byHand"
  | "gone";
export function wordOf(s: Sending, needs: boolean): SendWord {
  // with sending off there is nothing to answer, except for one that may be there
  if (needs || (s.state === "needs_you" && (s.sending_on || s.reason === "lost")))
    return "needsYou";
  if (s.state === "needs_you") return "notSent";
  if (s.state === "none") return s.block === null ? "waiting" : "notSent";
  if (s.state === "waiting") return s.block === null ? "waiting" : "notSent";
  if (s.state === "removed") return s.reason === "by_hand" ? "byHand" : "gone";
  if (s.status === "paid") return "paid";
  if (s.status === "approved") return "approved";
  return s.status === "voided" || s.status === "deleted" ? "deleted" : "draft";
}
export const WORD_TONE = {
  notSent: "neutral",
  waiting: "neutral",
  needsYou: "warning",
  draft: "accent",
  approved: "success",
  paid: "success",
  deleted: "neutral",
  byHand: "neutral",
  gone: "neutral",
} as const satisfies Record<SendWord, string>;

const SHORT = /^[!\w-]{1,50}$/;
const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/**
 * The page of a bill or a credit note in Xero (its guides to deep links). The practice has no pages.
 * The short code makes Xero open the right organisation for somebody who has several.
 */
export function xeroUrl(
  s: Pick<Sending, "provider" | "external_id" | "short_code" | "credit">,
): string | null {
  if (s.provider !== "xero" || !s.external_id || !ID.test(s.external_id)) return null;
  const page = s.credit
    ? `/AccountsPayable/ViewCreditNote.aspx?creditNoteID=${s.external_id}`
    : `/AccountsPayable/Edit.aspx?InvoiceID=${s.external_id}`;
  return s.short_code && SHORT.test(s.short_code)
    ? `https://go.xero.com/organisationlogin/default.aspx?shortcode=${encodeURIComponent(s.short_code)}&redirecturl=${page}`
    : `https://go.xero.com${page}`;
}

/** "Send to Xero" has something to do for this person. */
export const canSend = (s: BillSending, voided: boolean) =>
  s.may &&
  s.sending_on &&
  !voided &&
  (((s.state === "none" || s.state === "waiting") &&
    s.block !== null &&
    ["wages", "by_hand", "before", "elsewhere"].includes(s.block)) ||
    (s.state === "removed" && s.reason === "by_hand") ||
    (s.state === "sent" && (s.status === "voided" || s.status === "deleted")));
/** Questions that another try can answer: whatever was wrong is put right in Xero or here first. */
const AGAIN: readonly string[] = [
  "lost",
  "figures",
  "refused",
  "failed",
  "locked",
  "capital",
  "number",
  "vat_too_much",
  "vat_rate",
  "rounding",
  "account",
  "no_part",
  "figures_left",
];
export const canRetry = (reason: Sending["reason"]) => reason !== null && AGAIN.includes(reason);

/** Marking a bill as paid asks whether the payment is in the books too: only for one that is there and is still read. */
export const asksBooks = (s: BillSending | null) =>
  !!s && s.state === "sent" && !s.credit && !s.disconnected && s.external_id !== null;

/** Pence that came as text, or as a number. */
export const penceOf = (v: string | number | null | undefined) => Number(v ?? 0);
/** An amount as it is there: pounds, unless somebody entered it in another currency. */
export const amountThere = (pence: string | number | null | undefined, currency: string | null) =>
  currency && currency !== "GBP" && /^[A-Z]{3}$/.test(currency)
    ? new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(penceOf(pence) / 100)
    : formatPence(penceOf(pence));
