import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import type { FlowState } from "../flow";
import type { GuestBooking, OnlineItem, PublicMenu } from "../types";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }) }));
vi.mock("../actions", () => ({}));

const { BookingFlow, DetailsStep, DoneStep, PayStep, WhenStep } = await import("./booking-flow");
const { ManageView } = await import("./manage-booking");

const html = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages} timeZone="Europe/London">
      {node}
    </NextIntlClientProvider>,
  );
const nothing = () => {};

const item: OnlineItem = {
  key: "t:1",
  kind: "treatment",
  name: "Swedish massage",
  category: "Massage",
  description: "Firm <b>pressure</b>",
  inclusions: null,
  treatments: null,
  minutes: 60,
  price_pence: 8000,
  party_min: 1,
  party_max: 1,
  consultation: true,
};
const menu: PublicMenu = {
  spa: "Oak Spa",
  business: "Oak Hotels",
  phone: "020 7946 0001",
  policy: "Arrive early.",
  privacy_url: "https://hotel.co.uk/privacy",
  accent: null,
  theme: "light",
  days_ahead: 60,
  cancel_hours: 24,
  request: true,
  demo: false,
  payment: "none",
  items: [item],
};
const at = "2027-07-02T09:00:00+00:00";
const state: FlowState = {
  step: "details",
  item,
  party: 1,
  on: "2027-07-02",
  times: [at],
  startsAt: at,
  guest: { name: "", email: "", phone: "" },
  sending: false,
  error: null,
  quote: null,
  booked: null,
  payUrl: null,
};
const details = (s: Partial<FlowState>, i: Partial<OnlineItem> = {}, m: Partial<PublicMenu> = {}) =>
  html(
    <DetailsStep
      state={{ ...state, item: { ...item, ...i }, ...s }}
      item={{ ...item, ...i }}
      startsAt={at}
      menu={{ ...menu, ...m }}
      onBack={nothing}
      onSubmit={nothing}
    />,
  );

describe("choosing", () => {
  const flow = (m: Partial<PublicMenu>) =>
    html(<BookingFlow slug="oak-spa" menu={{ ...menu, ...m }} mode="page" today="2027-07-01" />);
  it("lists each item with its price per person, as plain text", () => {
    expect(flow({})).toContain("£80.00 per person");
    expect(flow({})).toContain("Firm &lt;b&gt;pressure&lt;/b&gt;");
    expect(flow({})).not.toContain("Demonstration");
  });
  it("says so on a demo spa", () => {
    expect(flow({ demo: true })).toContain("Demonstration: no real booking is made.");
  });
});

describe("date and time", () => {
  const when = (i: Partial<OnlineItem>, s: Partial<FlowState> = {}) =>
    html(
      <WhenStep
        state={{ ...state, step: "when", startsAt: null, ...s }}
        item={{ ...item, ...i }}
        first="2027-07-01"
        last="2027-07-03"
        onBack={nothing}
        onParty={nothing}
        onDay={nothing}
        onTime={nothing}
      />,
    );
  it("asks for the number of guests only when there is a choice", () => {
    expect(when({})).not.toContain("<select");
    expect(when({ party_min: 2, party_max: 2 })).not.toContain("<select");
    expect(when({ party_max: 4 }).match(/<option/g)).toHaveLength(4);
  });
  it("shows London times and only days that can be booked", () => {
    const page = when({});
    expect(page).toContain(">10:00<");
    expect(page).toContain("03/07");
    expect(page).not.toContain("04/07");
  });
  it("offers the next day when a day is full, except on the last day", () => {
    expect(when({}, { times: [] })).toContain("Try the next day");
    expect(when({}, { times: [], on: "2027-07-03" })).not.toContain("Try the next day");
  });
});

describe("details", () => {
  it("shows the total for everyone, the policy and the business's privacy notice", () => {
    const page = details({ party: 2 }, { party_min: 2, party_max: 2 });
    expect(page).toContain("Total £160.00, VAT included");
    expect(page).toContain("Arrive early.");
    expect(page).toContain('href="https://hotel.co.uk/privacy"');
    expect(page).toContain("You can cancel online until 24 hours before.");
  });
  it("mentions the health questionnaire only when there is one, and never asks for health details", () => {
    const line = "You will complete a short health questionnaire when you arrive.";
    expect(details({})).toContain(line);
    expect(details({}, { consultation: false })).not.toContain(line);
    expect(details({})).not.toContain("<textarea");
  });
  it("says Request when staff must accept and Book when they need not", () => {
    expect(details({})).toContain("Send booking request");
    expect(details({}, {}, { request: false })).toContain(">Book<");
  });
});

describe("the card step", () => {
  const terms = "I agree that Oak Spa may charge this card up to £40.00.";
  const pay = (mode: "guarantee" | "deposit", amount: number) =>
    html(
      <PayStep
        state={{ ...state, step: "pay" }}
        item={item}
        startsAt={at}
        quote={{ mode, amount_pence: amount, agreed_pence: 4000, terms }}
        menu={{ ...menu, payment: mode }}
        onBack={nothing}
        onAgree={nothing}
      />,
    );
  it("shows the amount, the spa's rules and an unticked box with the exact words", () => {
    const page = pay("deposit", 4000);
    expect(page).toContain("To pay now: £40.00");
    expect(page).toContain("Arrive early.");
    expect(page).toContain(terms);
    expect(page).toMatch(/<input[^>]*type="checkbox"/);
    expect(page).not.toMatch(/<input[^>]*checked/);
    expect(page).toContain("Continue to Stripe");
  });
  it("says nothing is taken for a guarantee", () => {
    expect(pay("guarantee", 0)).toContain("Nothing to pay now");
  });
  it("counts as a step and is announced in the details", () => {
    const page = details({}, {}, { payment: "guarantee" });
    expect(page).toContain("You will be asked for a card. Nothing is taken when you book.");
    expect(page).toContain(">Continue<");
  });
});

describe("done", () => {
  const done = (status: "requested" | "confirmed", mode: "page" | "embed") =>
    html(
      <DoneStep
        state={state}
        item={item}
        startsAt={at}
        booked={{ ref: "SPA-7K3P9", status, token: "secret" }}
        mode={mode}
      />,
    );
  it("does not call a request booked", () => {
    expect(done("requested", "page")).toContain("It is not booked until the spa accepts it.");
    expect(done("confirmed", "page")).toContain("Your time is booked.");
    expect(done("requested", "page")).toContain("SPA-7K3P9");
  });
  it("keeps the secret after the # and opens it outside a website's frame", () => {
    expect(done("requested", "page")).toContain("/book/manage#secret");
    expect(done("requested", "embed")).toContain('target="_blank"');
    expect(done("requested", "page")).not.toContain('target="_blank"');
  });
});

describe("the guest's own booking", () => {
  const booking: GuestBooking = {
    spa: "Oak Spa",
    phone: "020 7946 0001",
    policy: null,
    accent: null,
    theme: "light",
    demo: false,
    ref: "SPA-7K3P9",
    status: "requested",
    party: 1,
    total_pence: 8000,
    items: [{ name: "Swedish massage", starts_at: at, minutes: 60 }],
    cancel_by: "2027-07-01T09:00:00+00:00",
    can_cancel: true,
    cancelled_by: null,
  };
  const view = (shown: Parameters<typeof ManageView>[0]["shown"], error = null) =>
    html(
      <ManageView shown={shown} error={error} onRetry={nothing} onCancel={async () => nothing()} />,
    );
  const of = (change: Partial<GuestBooking>) =>
    view({ state: "booking", booking: { ...booking, ...change } });

  it("explains a cut-off or unknown link", () => {
    expect(view({ state: "incomplete" })).toContain("This link is incomplete");
    expect(view({ state: "gone" })).toContain("Booking not found");
    expect(view({ state: "failed" })).toContain("Try again");
  });
  it("offers to cancel in time, and the phone number afterwards", () => {
    expect(of({})).toContain("Cancel booking");
    const late = of({ can_cancel: false, status: "confirmed" });
    expect(late).not.toContain("Cancel booking");
    expect(late).toContain("To change or cancel, call 020 7946 0001.");
  });
  it("says who cancelled", () => {
    const ended = { status: "cancelled", can_cancel: false } as const;
    expect(of({ ...ended, cancelled_by: "guest" })).toContain("You cancelled this booking");
    expect(of({ ...ended, cancelled_by: "spa" })).toContain("The spa declined or cancelled");
  });

  const payment = {
    mode: "deposit" as const,
    amount_pence: 2000,
    terms_amount_pence: 2000,
    terms: "I agree to pay a deposit.",
    refund_pence: 0,
    fee_pence: 0,
  };
  it("does not call a held time booked, and offers to finish or let it go", () => {
    const page = of({ status: "awaiting_payment", ref: null, hold_until: at, payment });
    expect(page).toContain("It is not booked until Stripe confirms your card.");
    expect(page).toContain("Continue to Stripe");
    expect(page).toContain("Let this time go");
    expect(page).not.toContain("Paid £");
  });
  it("offers another time once the hold has gone, and says a late payment is returned", () => {
    const gone = { ref: null, slug: "oak-spa", can_cancel: false, payment } as const;
    const ended = of({ ...gone, status: "payment_ended" });
    expect(ended).toContain("You have not been booked");
    expect(ended).toContain('href="/book/oak-spa"');
    expect(of({ ...gone, status: "payment_refunded" })).toContain(
      "£20.00 is being refunded in full.",
    );
  });
  it("never says that nothing was taken while Stripe has not answered", () => {
    const page = of({
      status: "payment_checking",
      ref: null,
      slug: "oak-spa",
      can_cancel: false,
      payment,
    });
    expect(page).toContain("Checking with Stripe");
    expect(page).not.toContain("not been booked");
    expect(page).not.toContain('href="/book/oak-spa"');
    expect(page).not.toContain("Continue to Stripe");
  });
  it("shows what was paid, what is left, and money returned", () => {
    const page = of({ status: "confirmed", payment: { ...payment, refund_pence: 500 } });
    expect(page).toContain("Paid £20.00.");
    expect(page).toContain("To pay at the spa: £60.00.");
    expect(page).toContain("Refund: £5.00. It can take 5 to 10 days to reach your account.");
    expect(page).toContain("I agree to pay a deposit.");
  });
});
