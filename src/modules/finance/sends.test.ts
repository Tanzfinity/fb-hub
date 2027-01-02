import { describe, expect, it } from "vitest";
import { STOPS } from "@/core/integrations/accounts/send";
import messages from "@/messages/en-GB.json";
import {
  asksBooks,
  canRetry,
  canSend,
  PAY_WHYS,
  PHOTO_WHYS,
  PROBLEM_KINDS,
  wordOf,
  WORD_TONE,
  xeroUrl,
  type BillSending,
} from "./sends";

const ID = "220ddca8-3144-4085-9a88-2d72c5133734";
const s = (more: Partial<BillSending> = {}): BillSending => ({
  bill_id: "b",
  seen: "x",
  provider: "xero",
  name: "Oakmere",
  state: "sent",
  reason: null,
  block: null,
  sending_on: true,
  pay: false,
  detail: {},
  external_id: ID,
  short_code: "!23vMK",
  credit: false,
  ours: true,
  sent_at: null,
  approved_on: null,
  status: "draft",
  read_at: null,
  total: "100",
  currency: "GBP",
  paid: "0",
  paid_on: null,
  unread_since: null,
  disconnected: false,
  photos_waiting: 0,
  photos_sent: 0,
  may: true,
  problems: [],
  ...more,
});

describe("the page in Xero", () => {
  it("opens the right organisation", () =>
    expect(xeroUrl(s())).toBe(
      `https://go.xero.com/organisationlogin/default.aspx?shortcode=!23vMK&redirecturl=/AccountsPayable/Edit.aspx?InvoiceID=${ID}`,
    ));
  it("without a short code, or with one that is none, goes to the bill", () => {
    for (const short_code of [null, "a&b=c", "x".repeat(60)])
      expect(xeroUrl(s({ short_code }))).toBe(
        `https://go.xero.com/AccountsPayable/Edit.aspx?InvoiceID=${ID}`,
      );
  });
  it("a credit note has a page of its own", () =>
    expect(xeroUrl(s({ credit: true }))).toBe(
      `https://go.xero.com/organisationlogin/default.aspx?shortcode=!23vMK&redirecturl=/AccountsPayable/ViewCreditNote.aspx?creditNoteID=${ID}`,
    ));
  it("none for the practice, or what is no bill of Xero", () => {
    for (const more of [
      { provider: "mock_xero" },
      { external_id: null },
      { external_id: "javascript:1" },
    ])
      expect(xeroUrl(s(more))).toBeNull();
  });
});

describe("one word", () => {
  it.each([
    [{}, false, "draft"],
    [{ status: "submitted" }, false, "draft"],
    [{ status: "approved" }, false, "approved"],
    [{ status: "paid" }, false, "paid"],
    [{ status: "paid" }, true, "needsYou"],
    [{ status: "voided" }, false, "deleted"],
    [{ state: "needs_you", reason: "same", status: null }, false, "needsYou"],
    [{ state: "needs_you", reason: "same", status: null, sending_on: false }, false, "notSent"],
    [{ state: "needs_you", reason: "lost", status: null, sending_on: false }, false, "needsYou"],
    [{ state: "waiting", status: null }, false, "waiting"],
    [{ state: "waiting", status: null, block: "not_approved" }, false, "notSent"],
    [{ state: "none", status: null }, false, "waiting"],
    [{ state: "none", status: null, block: "by_hand" }, false, "notSent"],
    [{ state: "removed", reason: "by_hand", status: null }, false, "byHand"],
    [{ state: "removed", reason: "void", status: null }, false, "gone"],
  ] as const)("%j %s: %s", (more, needs, word) => expect(wordOf(s(more), needs)).toBe(word));
});

describe("what a person can press", () => {
  const none = { state: "none", status: null, external_id: null } as const;
  it("sending is for what doesn't go by itself, was deleted there, or was closed", () => {
    for (const block of ["wages", "by_hand", "before", "elsewhere"] as const)
      expect(canSend(s({ ...none, block }), false)).toBe(true);
    // it was on its way and something changed: its kind of cost is wages now, or it went to another organisation
    for (const block of ["wages", "by_hand", "before", "elsewhere"] as const)
      expect(canSend(s({ ...none, state: "waiting", block }), false)).toBe(true);
    expect(canSend(s({ ...none, state: "waiting" }), false)).toBe(false);
    for (const block of [null, "not_approved", "sent_back", "company", "off", "stopped"] as const)
      expect(canSend(s({ ...none, block }), false)).toBe(false);
    expect(canSend(s({ status: "deleted" }), false)).toBe(true);
    expect(canSend(s({ state: "removed", reason: "by_hand" }), false)).toBe(true);
    expect(canSend(s(), false)).toBe(false);
  });
  it("never for somebody who can't, with sending off, or for a voided bill", () => {
    const b = s({ ...none, block: "by_hand" });
    expect(canSend({ ...b, may: false }, false)).toBe(false);
    expect(canSend({ ...b, sending_on: false }, false)).toBe(false);
    expect(canSend(b, true)).toBe(false);
  });
  it("trying again is not offered where a question has its own answers", () => {
    for (const r of [
      "same",
      "twice",
      "which_account",
      "which_part",
      "which_supplier",
      "mixed_vat",
      "no_vat",
    ] as const)
      expect(canRetry(r)).toBe(false);
    for (const r of ["lost", "locked", "refused", "account"] as const)
      expect(canRetry(r)).toBe(true);
  });
  it("B6 the question about the books is only for a bill that is there and still read", () => {
    expect(asksBooks(s())).toBe(true);
    expect(asksBooks(s({ sending_on: false }))).toBe(true);
    for (const more of [
      { disconnected: true },
      { credit: true },
      { external_id: null },
      { state: "needs_you" },
    ] as const)
      expect(asksBooks(s(more))).toBe(false);
    expect(asksBooks(null)).toBe(false);
  });
});

describe("words for everything", () => {
  const m = messages.finance.sends;
  it("every reason, block, problem and why has its own", () => {
    for (const r of [
      ...STOPS,
      "same",
      "twice",
      "lost",
      "figures",
      "figures_left",
      "refused",
      "failed",
    ])
      expect(Object.keys(m.ask), r).toContain(r);
    for (const b of [
      "not_approved",
      "sent_back",
      "company",
      "wages",
      "by_hand",
      "before",
      "elsewhere",
      "off",
      "stopped",
    ])
      expect(Object.keys(m.block), b).toContain(b);
    for (const k of PROBLEM_KINDS) expect(Object.keys(m.problem), k).toContain(k);
    for (const k of PAY_WHYS) expect(Object.keys(m.why), k).toContain(k);
    for (const k of PHOTO_WHYS) expect(Object.keys(m.photo), k).toContain(k);
    for (const k of Object.keys(WORD_TONE)) expect(Object.keys(m.word), k).toContain(k);
  });
});
