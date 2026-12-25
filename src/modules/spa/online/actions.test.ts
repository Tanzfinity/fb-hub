import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/core/visitor/client", () => ({ visitorClient: () => ({ rpc }) }));

const { requestAction } = await import("./actions");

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
});
