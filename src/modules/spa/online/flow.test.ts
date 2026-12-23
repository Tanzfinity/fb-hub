import { describe, expect, it } from "vitest";
import {
  addDays,
  byPartOfDay,
  flowReducer,
  startFlow,
  stepsFor,
  totalPence,
  weekFrom,
} from "./flow";
import type { OnlineItem } from "./types";

const single: OnlineItem = {
  key: "t:1",
  kind: "treatment",
  name: "Swedish massage",
  category: "Massage",
  description: null,
  inclusions: null,
  treatments: null,
  minutes: 60,
  price_pence: 8000,
  party_min: 1,
  party_max: 1,
  consultation: true,
};
const couple: OnlineItem = { ...single, key: "t:2", price_pence: 7500, party_min: 2, party_max: 2 };
const session: OnlineItem = { ...single, key: "t:3", price_pence: 3000, party_max: 4 };
const guest = { name: "Sam Hill", email: "sam@example.com", phone: "020 7946 0001" };
const at = "2027-01-02T09:00:00+00:00";

const chosen = (item: OnlineItem) =>
  flowReducer(startFlow("2026-12-23"), { type: "choose", item, party: item.party_min });
const ready = () => {
  let s = flowReducer(chosen(single), { type: "day", on: "2027-01-02" });
  s = flowReducer(s, { type: "times", on: "2027-01-02", times: [at] });
  s = flowReducer(s, { type: "time", startsAt: at });
  return flowReducer(s, { type: "guest", guest });
};

describe("the booking steps", () => {
  it("fixes a couples treatment at two guests and multiplies the price by the guests", () => {
    const s = chosen(couple);
    expect(s.party).toBe(2);
    expect(totalPence(s)).toBe(15000);
    expect(flowReducer(s, { type: "party", party: 1 }).party).toBe(2);
    expect(totalPence(flowReducer(chosen(session), { type: "party", party: 3 }))).toBe(9000);
  });

  it("forgets the time when the treatment, party or day changes", () => {
    expect(flowReducer(ready(), { type: "choose", item: session, party: 1 }).startsAt).toBeNull();
    expect(flowReducer(ready(), { type: "day", on: "2027-01-03" }).startsAt).toBeNull();
  });

  it("ignores times that arrive late for another day", () => {
    const s = flowReducer(chosen(single), { type: "day", on: "2027-01-02" });
    expect(flowReducer(s, { type: "times", on: "2027-01-01", times: [at] }).times).toBeNull();
  });

  it("sends once: a second press while sending changes nothing", () => {
    const sending = flowReducer(ready(), { type: "send" });
    expect(sending.sending).toBe(true);
    expect(flowReducer(sending, { type: "send" })).toBe(sending);
  });

  it("keeps the guest's details and asks for new times when the time has gone", () => {
    const s = flowReducer(flowReducer(ready(), { type: "send" }), {
      type: "failed",
      error: "gone",
    });
    expect(s).toMatchObject({ step: "when", guest, startsAt: null, times: null, error: "gone" });
    expect(s.sending).toBe(false);
  });

  it("stays on the details when the spa is busy, and finishes on success", () => {
    const sending = flowReducer(ready(), { type: "send" });
    expect(flowReducer(sending, { type: "failed", error: "busy" })).toMatchObject({
      step: "details",
      guest,
      startsAt: at,
    });
    expect(flowReducer(sending, { type: "failed", error: "price" }).step).toBe("choose");
    const booked = { ref: "SPA-7K3P9", status: "requested" as const, token: "x" };
    expect(flowReducer(sending, { type: "booked", booked })).toMatchObject({
      step: "done",
      booked,
    });
  });
});

describe("the card step", () => {
  const quote = {
    mode: "deposit",
    amount_pence: 2000,
    agreed_pence: 2000,
    terms: "I agree",
  } as const;

  it("is counted only when the spa asks for a card", () => {
    expect(stepsFor("none")).toHaveLength(3);
    expect(stepsFor("guarantee")).toHaveLength(4);
  });

  it("shows the terms first, and is done only when there is a booking", () => {
    const pay = flowReducer(flowReducer(ready(), { type: "send" }), { type: "quote", quote });
    expect(pay).toMatchObject({ step: "pay", sending: false, quote, guest });
    const held = { status: "awaiting_payment" as const, token: "x" };
    const card = flowReducer(pay, { type: "booked", booked: held, payUrl: "https://x.stripe.com" });
    expect(card).toMatchObject({ step: "card", booked: held });
  });

  it("stays on the terms when Stripe's page cannot be opened", () => {
    const pay = flowReducer(ready(), { type: "quote", quote });
    expect(flowReducer(pay, { type: "failed", error: "payment" }).step).toBe("pay");
    expect(flowReducer(pay, { type: "failed", error: "gone" })).toMatchObject({
      step: "when",
      guest,
    });
  });
});

describe("days and times", () => {
  it("counts days across a clock change and stays inside the window", () => {
    expect(addDays("2027-03-27", 2)).toBe("2027-03-29");
    expect(weekFrom("2026-12-30", "2027-01-02")).toEqual([
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
    ]);
  });

  it("groups times by London time", () => {
    const groups = byPartOfDay([
      "2027-07-01T10:45:00+00:00",
      "2027-07-01T11:00:00+00:00",
      "2027-07-01T16:00:00+00:00",
    ]);
    expect(groups.map((g) => [g.part, g.times.length])).toEqual([
      ["morning", 1],
      ["afternoon", 1],
      ["evening", 1],
    ]);
  });
});
