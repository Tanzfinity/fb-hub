// The cards of a bill in Xero: what each person is told, and what they can press.
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider, createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import { STOPS } from "@/core/integrations/accounts/send";
import messages from "@/messages/en-GB.json";
import type { BillSending, SendProblem, Sends } from "../sends";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("../send-actions", () => ({
  answerSend: vi.fn(),
  closeSend: vi.fn(),
  lookedAtSend: vi.fn(),
  saveLinkSend: vi.fn(),
  sendBills: vi.fn(),
}));
vi.mock("../actions", () => ({}));
const { BillInXero } = await import("./bill-sending");
const { BillsInXero } = await import("./bills-in-xero");
const html = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages} timeZone="Europe/London">
      {node}
    </NextIntlClientProvider>,
  );
const m = messages.finance.sends;
const SENT: BillSending = {
  bill_id: "b",
  seen: "1",
  provider: "xero",
  name: "Oak Hotels",
  state: "sent",
  reason: null,
  block: null,
  sending_on: true,
  pay: false,
  detail: {},
  external_id: "x",
  short_code: null,
  credit: false,
  ours: true,
  sent_at: "2027-01-02T10:00:00Z",
  approved_on: null,
  status: "draft",
  read_at: "2027-01-03T02:00:00Z",
  total: "24000",
  currency: "GBP",
  paid: "0",
  paid_on: null,
  unread_since: null,
  disconnected: false,
  photos_waiting: 0,
  photos_sent: 1,
  may: true,
  problems: [],
};
const card = async (more: Partial<BillSending>, over: { voided?: boolean; paid?: boolean } = {}) =>
  html(
    await BillInXero({
      orgSlug: "oak",
      sending: { ...SENT, ...more },
      supplier: "Riverside Fish",
      voided: over.voided ?? false,
      paidHere: over.paid ?? false,
    }),
  ).replaceAll("&#x27;", "'");
const button = (text: string) => new RegExp(`<button[^>]*>[^<]*${text}`);
const candidate = {
  id: "c1",
  supplier: "Riverside Fishmongers",
  number: "INV-7",
  bill_date: "2027-01-01",
  total: "24000",
  currency: "GBP",
  status: "approved",
} as const;
const ask = { state: "needs_you", status: null, external_id: null } as const;

describe("one bill", () => {
  it("B1 B2 B4 says how far it is, and that one paid in both counts once", async () => {
    const paid = { status: "paid", paid: "24000", paid_on: "2027-01-03" } as const;
    expect(await card(paid)).toContain("£240.00 on 03/01/2027");
    expect(await card(paid)).not.toContain(m.both);
    expect(await card(paid, { paid: true })).toContain(m.both);
    expect(await card({ status: "approved", paid: "10000" })).toContain(m.fact.part);
  });
  it("always says that nothing is approved or paid from here", async () => {
    for (const more of [{}, ask, { state: "none", block: "wages" }] as const)
      expect(
        await card({
          ...more,
          reason: "state" in more && more.state === "needs_you" ? "lost" : null,
        }),
      ).toContain(m.never);
  });
  it("S6 one that is there is asked, with what it is there", async () => {
    const page = await card({ ...ask, reason: "same", detail: { candidates: [candidate] } });
    for (const t of [
      "Riverside Fishmongers, INV-7, 01/01/2027",
      "£240.00, Approved",
      m.answer.same,
      m.answer.not_same,
    ])
      expect(page).toContain(t);
    expect(page).toContain('value="same:c1"');
    expect(page).not.toMatch(button(m.again));
  });
  it("one that belongs to another bill here: only answers that can be given", async () => {
    const page = await card({ ...ask, reason: "twice", detail: { candidates: [candidate] } });
    expect(page).toContain("Riverside Fishmongers, INV-7, 01/01/2027");
    expect(page).toContain('value="not_same:true"');
    expect(page).not.toContain('value="same:');
  });
  it("in euros: never shown as pounds, and one without a day has none", async () => {
    const page = await card({
      ...ask,
      reason: "same",
      detail: { candidates: [{ ...candidate, bill_date: null, currency: "EUR" }] },
    });
    expect(page).toContain("Riverside Fishmongers, INV-7, no date");
    expect(page).toContain("€240.00, Approved");
    expect(page).not.toContain("£");
    expect(await card({ status: "paid", paid: "24000", currency: "EUR" })).toContain("€240.00");
  });
  it("somebody who can't see pay learns only that somebody has to answer", async () => {
    const page = await card({ ...ask, reason: "same", pay: true });
    expect(page).toContain(m.payAsk);
    expect(page).not.toMatch(/<button|<input/);
  });
  it("every reason has words without a code, and a way on", async () => {
    for (const reason of [
      ...STOPS,
      "twice",
      "lost",
      "figures",
      "figures_left",
      "refused",
      "failed",
    ] as const) {
      const page = await card({
        ...ask,
        reason,
        detail: { to: "2026-12-31", at20: "100", rest: "50" },
      });
      expect(page.replace(/<[^>]*>/g, " "), reason).not.toMatch(/finance\.sends|_|undefined|NaN/);
      expect(page, reason).toMatch(/<button/);
    }
  });
  it("B5 deleted there: it can be sent again. Without the right, or with sending off, it can't", async () => {
    const gone = {
      status: "deleted",
      external_id: null,
      problems: [problem("removed_there", { status: "deleted" })],
    } as const;
    expect(await card({ ...gone, problems: [...gone.problems] })).toMatch(button(m.again));
    expect(await card({ ...gone, problems: [...gone.problems], may: false })).not.toContain(
      "<button",
    );
    expect(await card({ ...gone, problems: [...gone.problems], sending_on: false })).not.toMatch(
      button(m.again),
    );
  });
  it("says since when nobody reads it", async () => {
    const page = await card({ unread_since: "2027-01-02T12:00:00Z", disconnected: true });
    expect(page).toContain("02/01/2027");
    expect(page).toContain("was ended");
  });
});

const problem = (
  kind: SendProblem["kind"],
  facts: SendProblem["facts"],
  more = {},
): SendProblem => ({
  kind,
  stamp: "s",
  looked: false,
  pay: false,
  facts,
  ...more,
});
describe("where the two disagree", () => {
  it("names both sides in pounds and days", async () => {
    const page = await card({
      problems: [
        problem("differs", {
          fields: [
            { what: "total", here: 24000, there: "25000" },
            { what: "bill_date", here: "2027-01-01", there: "2027-01-02" },
            { what: "number", here: null, there: "7" },
            { what: "cost", here: null, there: null },
            { what: "photos", here: null, there: null },
          ],
        }),
      ],
    });
    for (const t of [
      "Total. Here: £240.00. In Xero: £250.00.",
      "Bill date. Here: 01/01/2027. In Xero: 02/01/2027.",
      "Number. Here: none. In Xero: 7.",
      `Kind of cost. ${m.differs.changed}`,
      `Photos. ${m.differs.added}`,
    ])
      expect(page).toContain(t);
    expect(page).toContain(m.word.needsYou);
  });
  it("one that was looked at stays to read, without a button, and no longer needs anybody", async () => {
    const page = await card({
      problems: [problem("not_there", { on: "2027-01-02", pence: 500 }, { looked: true })],
    });
    expect(page).toContain(m.lookedAlready);
    expect(page).not.toContain("<button");
    expect(page).not.toContain(m.word.needsYou);
  });
  it("about pay: no amount for somebody who can't see it", async () => {
    const page = await card({
      problems: [problem("differs", {}, { pay: true })],
      total: null,
      paid: null,
    });
    expect(page).toContain(m.payLook);
    expect(page).not.toMatch(/£|<button/);
  });
});

describe("the list", () => {
  const list = async (more: Partial<Sends>) =>
    html(
      await BillsInXero({
        orgSlug: "oak",
        href: (id) => `/b/${id}`,
        sends: {
          on: true,
          may: true,
          in_books: [],
          unread: null,
          rows: [],
          counts: { draft: 0, approved: 0, paid: 0, needs_you: 0 },
          not_approved: 0,
          on_the_way: 0,
          to_send: [],
          ...more,
        },
      }),
    );
  it("is empty at first, and says when sending is off", async () => {
    expect(await list({})).toContain(m.none);
    expect(await list({ on: false })).toContain(m.offNote);
  });
  it("says that a long list takes longer than a day's calls", async () => {
    expect(await list({ on_the_way: 300 })).toContain(m.longList);
    expect(await list({ on_the_way: 30 })).not.toContain(m.longList);
  });
  it("names what each needs, and offers the ticked list", async () => {
    const row = {
      needs: true,
      supplier: "Fish",
      number: "7",
      bill_date: "2027-01-01",
      total_here: 500,
      problem: null,
      problem_pay: false,
    };
    const page = await list({
      rows: [{ ...SENT, ...ask, ...row, reason: "same" }],
      counts: { draft: 0, approved: 0, paid: 0, needs_you: 1 },
      to_send: [
        {
          bill_id: "t",
          supplier: "Bread",
          number: null,
          bill_date: "2027-01-01",
          total_here: 900,
          credit: false,
        },
      ],
    });
    for (const t of [m.askShort.same, 'href="/b/b"', "Bread", "1 bill goes only when you send it"])
      expect(page).toContain(t);
  });
});
