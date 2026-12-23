import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("./data", () => ({ visitorClient: () => ({ rpc }) }));

const callSpaPay = vi.hoisted(() => vi.fn());
vi.mock("./pay-call", () => ({ callSpaPay }));

const { requestAction, startAction } = await import("./actions");

const input = {
  slug: "oak-spa",
  key: "t:11111111-1111-4111-8111-111111111111",
  party: 1,
  startsAt: "2027-01-10T09:00:00Z",
  totalPence: 8000,
  name: "Sam Hill",
  email: "sam@example.com",
  phone: "020 7946 0001",
  challenge: "v1.1.a",
  signature: "b",
  solution: "1",
};

beforeEach(() => rpc.mockReset());

describe("requestAction", () => {
  // the database answers a refusal, and does not raise it, so that the spent form check is kept
  it.each([
    ["SP409", "price"],
    ["SP410", "gone"],
    ["SP429", "busy"],
    ["22023", "invalid"],
  ])("turns the refusal %s into %s", async (code, word) => {
    rpc.mockResolvedValue({ data: { error: code }, error: null });
    expect(await requestAction(input)).toEqual({ ok: false, error: word });
  });

  it("passes a booking on", async () => {
    const booked = { ref: "SPA-1", status: "requested", token: "x" };
    rpc.mockResolvedValue({ data: booked, error: null });
    expect(await requestAction(input)).toEqual({ ok: true, booked });
  });

  it("sends back what the guest agreed to, and nothing about a card otherwise", async () => {
    rpc.mockResolvedValue({ data: { status: "requested", token: "x" }, error: null });
    await requestAction(input);
    expect(rpc.mock.calls[0][1].p_payload).not.toHaveProperty("agreed_terms");
    await requestAction({ ...input, agreedPence: 4000, agreedTerms: "I agree" });
    expect(rpc.mock.calls[1][1].p_payload).toMatchObject({
      agreed_pence: 4000,
      agreed_terms: "I agree",
    });
  });
});

describe("startAction", () => {
  it("asks for Stripe's page only with a whole private link", async () => {
    expect(await startAction("short")).toEqual({ ok: false, error: "payment" });
    expect(callSpaPay).not.toHaveBeenCalled();
    callSpaPay.mockResolvedValueOnce({ url: "https://checkout.stripe.com/x" });
    expect(await startAction("a".repeat(43))).toMatchObject({ ok: true });
    callSpaPay.mockResolvedValueOnce(null);
    expect(await startAction("a".repeat(43))).toEqual({ ok: false, error: "payment" });
  });
});
