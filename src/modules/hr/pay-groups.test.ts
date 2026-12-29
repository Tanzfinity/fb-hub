import { expect, it } from "vitest";
import { openRequests, type PayRequest } from "./pay-groups";

const ask = (pence: number, over: Partial<PayRequest> = {}) =>
  ({
    kind: "bonus",
    state: "waiting",
    pence,
    can_decide: true,
    asked_by_me: false,
    ...over,
  }) as PayRequest;

it("adds up what is open, and apart from it what this person may agree to", () => {
  const r = openRequests(
    [
      ask(15_000),
      ask(20_000),
      ask(25_000, { can_decide: false, asked_by_me: true }),
      ask(9_900, { state: "approved" }),
      ask(1_520, { kind: "rate" }),
    ],
    "bonus",
  );
  expect([r.open.length, r.total, r.canDecide.length, r.canDecideTotal, r.yours]).toEqual([
    3, 60_000, 2, 35_000, 1,
  ]);
});
