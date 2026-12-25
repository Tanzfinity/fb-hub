import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import { documentLink, mailto } from "../link";
import type { DocumentContent, PublicDocument } from "../types";
import { DocumentView } from "./document-view";
import { OrganiserView } from "./organiser-page";

vi.mock("../public-actions", () => ({
  acceptDocument: vi.fn(),
  documentChallenge: vi.fn(),
  openDocument: vi.fn(),
}));

const content: DocumentContent = {
  kind: "contract",
  seller: {
    name: "Harbour House Ltd",
    address: "1 Quay\nTown",
    phone: "020 7946 0001",
    email: null,
    privacy_url: "https://example.com/privacy",
  },
  client: { name: "Sam <b>Hill</b>", company: null, address: null },
  event: {
    title: "Hill party",
    type: "party",
    starts_at: "2027-06-05T11:00:00Z",
    ends_at: "2027-06-05T22:00:00Z",
    venue: "Harbour House",
    room: "Terrace",
  },
  guests: 80,
  minimum: 70,
  valid_until: "2027-01-08",
  notes: null,
  lines: [
    {
      name: "Menu",
      note: null,
      per_person: true,
      quantity: 80,
      price_pence: 1200,
      vat_bp: 2000,
      total_pence: 96000,
    },
  ],
  total_pence: 96000,
  vat: {
    show_ex_vat: false,
    net_pence: 80000,
    vat_pence: 16000,
    rates: [{ vat_bp: 2000, gross_pence: 96000, net_pence: 80000, vat_pence: 16000 }],
  },
  deposit_pence: 20000,
  deposit_due_on: "2027-01-10",
  payments: [],
  balance_pence: 76000,
  terms: { version: 3, sections: [{ heading: "Cancellation", text: "Our words." }] },
};
const doc = (over: Partial<PublicDocument> = {}): PublicDocument => ({
  state: "open",
  kind: "contract",
  version: 2,
  issued_at: "2026-12-25T10:00:00Z",
  venue: "Harbour House Ltd",
  phone: "020 7946 0001",
  demo: false,
  newer: false,
  fingerprint: "abcdef0123456789abcdef",
  content,
  ...over,
});
const wrap = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages} timeZone="Europe/London">
      {node}
    </NextIntlClientProvider>,
  );
const page = (shown: React.ComponentProps<typeof OrganiserView>["shown"]) =>
  wrap(<OrganiserView shown={shown} onReload={vi.fn()} accept={vi.fn()} />);
const at = (over: Partial<PublicDocument>) => page({ state: "document", document: doc(over) });

describe("the organiser's page", () => {
  it("shows an open contract with its terms and a way to accept it", () => {
    const html = at({});
    expect(html).toContain("Accept this contract");
    expect(html).toContain("Our words.");
    expect(html).toContain("Terms (version 3)");
    expect(html).not.toContain("Demonstration");
  });

  it("shows names as plain text", () => {
    expect(at({})).toContain("Sam &lt;b&gt;Hill&lt;/b&gt;");
  });

  it.each([
    ["replaced", "This contract has been replaced"],
    ["withdrawn", "This contract has been withdrawn"],
    ["expired", "This contract has expired"],
    ["changed", "This contract can no longer be accepted"],
    ["past", "The event for this contract is over"],
  ] as const)("cannot be accepted once %s", (state, words) => {
    const html = at({ state, content: undefined, fingerprint: undefined });
    expect(html).toContain(words);
    expect(html).toContain("020 7946 0001");
    expect(html).not.toContain("<form");
  });

  it("keeps an accepted contract readable, without the form, and mentions a newer one", () => {
    const accepted = {
      name: "Sam Hill",
      on: "2026-12-26",
      at: "2026-12-26T09:30:00Z",
      how: "online",
    } as const;
    const html = at({ state: "accepted", accepted, newer: true });
    expect(html).toContain("Accepted by Sam Hill, 26/12/2026, 09:30.");
    expect(html).toContain("confirm your booking separately");
    expect(html).toContain("has made a newer version");
    expect(html).toContain("£960.00");
    expect(html).not.toContain("<form");
  });

  it("says when it is a demonstration", () => {
    expect(at({ demo: true })).toContain("Demonstration: not a real contract.");
  });

  it("explains a link that is cut short, unknown or cannot be read", () => {
    expect(page({ state: "incomplete" })).toContain("This link is not complete");
    expect(page({ state: "gone" })).toContain("This link does not work");
    expect(page({ state: "failed" })).toContain("Try again");
  });
});

describe("the document", () => {
  it("can show prices without VAT, always with the total including it", () => {
    const html = wrap(
      <DocumentView content={{ ...content, vat: { ...content.vat!, show_ex_vat: true } }} />,
    );
    expect(html).toContain("80 guests at £10.00, 20% VAT");
    expect(html).toContain("Prices do not include VAT.");
    expect(html).toContain("Total including VAT");
    expect(html).toContain("£960.00");
  });

  it("never mentions VAT for a business that is not registered", () => {
    const html = wrap(<DocumentView content={{ ...content, vat: null }} />);
    expect(html).not.toContain("VAT");
    expect(html).toContain("£960.00");
  });

  it("shows the deposit, its date and what is left", () => {
    const html = wrap(<DocumentView content={content} />);
    expect(html).toContain("Deposit, due by 10/01/2027");
    expect(html).toContain("£760.00");
  });
});

describe("the link", () => {
  it("keeps the code after the # and encodes the email", () => {
    const link = documentLink("https://hub.test", "a_b-c");
    expect(link).toBe("https://hub.test/event-document#a_b-c");
    const mail = mailto({ to: "sam&co@example.com", subject: "Tea & cake", body: `Hi\n${link}` });
    expect(mail).toBe(
      "mailto:sam%26co%40example.com?subject=Tea%20%26%20cake&body=Hi%0D%0Ahttps%3A%2F%2Fhub.test%2Fevent-document%23a_b-c",
    );
  });
});
