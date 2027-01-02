// The card of one company, and the choice after signing in.
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider, createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import type { CompanyLink, Found, Links } from "../links";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("../link-actions", () => ({
  startLink: vi.fn(),
  chooseLink: vi.fn(),
  checkLink: vi.fn(),
  endLink: vi.fn(),
  switchLinks: vi.fn(),
}));
// the sections of the card have tests of their own
vi.mock("./link-split", () => ({ LinkSplit: () => null }));
vi.mock("./link-money", () => ({ LinkMoney: () => null }));
vi.mock("./link-send", () => ({ LinkSend: () => null }));
const { LinkCard } = await import("./link-card");
const { ChooseForm } = await import("./link-forms");
const html = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages} timeZone="Europe/London">
      {node}
    </NextIntlClientProvider>,
  );

const LINK: CompanyLink = {
  id: "l",
  provider: "xero",
  external_name: "Oak Hotels",
  status: "connected",
  connected_at: "2027-01-01T10:00:00Z",
  connected_by: "Olive",
  checked_at: null,
  lost_at: null,
  checks_left: 20,
  seen: "1",
  reads_bank: false,
  bills_in: "taventra",
  bills_from: null,
  sign_in_for: [],
  bank_read_at: null,
  bank_problem: null,
  bills_read_at: null,
  bills_problem: null,
  can_send: false,
  send_from: null,
  send_problem: null,
  has_sent: false,
  sent_read_at: null,
  sent_problem: null,
};
const LINKS: Links = {
  provider: "xero",
  off: null,
  may_manage: true,
  shared_demo: false,
  switched_on: true,
  companies: [],
};
const say = messages.finance.links;
const card = async (link: Partial<CompanyLink> | null, links: Partial<Links> = {}) =>
  html(
    await LinkCard({
      orgSlug: "oak",
      company: { id: "c", name: "Oak Ltd", archived: false, link: link && { ...LINK, ...link } },
      links: { ...LINKS, ...links },
    }),
  );
const button = (text: string) => new RegExp(`<button[^>]*>[^<]*${text}`);

describe("one company", () => {
  it("a colleague can sign in again while it is connected, without disconnecting first", async () => {
    const page = await card({});
    for (const t of [say.checkNow, say.signInAgain, say.disconnect])
      expect(page).toMatch(button(t));
  });
  it("needs a new permission from Xero: one button to sign in again, not two", async () => {
    const page = await card({ sign_in_for: ["bank"] });
    expect(page.match(new RegExp(button(say.signInAgain), "g"))).toHaveLength(1);
  });
  it("offers only what can be done", async () => {
    const lost = await card({ status: "sign_in_again", lost_at: "2027-01-02T10:00:00Z" });
    expect(lost).toMatch(button(say.signInAgain));
    expect(lost).not.toMatch(button(say.checkNow));
    const off = await card({}, { off: "business" });
    expect(off).not.toMatch(button(say.signInAgain));
    expect(off).toMatch(button(say.disconnect));
    expect(off).not.toContain("each night");
    expect(await card(null)).toMatch(button(say.connect));
    expect(await card({}, { may_manage: false })).not.toContain("<button");
  });
});

describe("choosing the organisation", () => {
  const found = (provider: Found["provider"]): Found => ({
    company: "Oak Ltd",
    provider,
    organisations: [{ id: "x", name: "Oak Hotels", currency: "GBP" }],
  });
  const form = (provider: Found["provider"]) =>
    html(<ChooseForm orgSlug="oak" start="s" found={found(provider)} cancelHref="/app/oak" />);
  it("says that cancelling here leaves something in Xero; the practice has nothing to leave", () => {
    expect(form("xero")).toContain("Xero still lists Taventra Hub");
    expect(form("mock_xero")).not.toContain("still lists");
  });
});

it("before disconnecting it says that months in use keep their figures", () => {
  expect(say.disconnectAsk).toContain("keep them until you take them away under Accounts");
});
