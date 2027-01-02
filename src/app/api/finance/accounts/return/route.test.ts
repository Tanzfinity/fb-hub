// R1–R3 of Finance Part 5, task 3: the address that the sign-in page sends people back to.
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  claims: { sub: "u" } as object | null,
  invoke: vi.fn(),
  log: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/log", () => ({ getLogger: () => ({ warn: state.log }) }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getClaims: async () => ({ data: state.claims && { claims: state.claims } }) },
    functions: { invoke: state.invoke },
  }),
}));
const { GET } = await import("./route");

const STATE = "a".repeat(64);
const START = "00000000-0000-4000-8000-00000000000d";
const PAGE = "/app/oak/finance/setup/accounts";
async function come(query: Record<string, string>, origin = "https://hub.example") {
  const res = await GET(
    new Request(`${origin}/api/finance/accounts/return?${new URLSearchParams(query)}`),
  );
  expect(res.status).toBe(303);
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(res.headers.get("referrer-policy")).toBe("no-referrer");
  return res.headers.get("location");
}
const answers = (data: unknown, error: unknown = null) =>
  state.invoke.mockResolvedValue({ data, error });

beforeEach(() => {
  state.claims = { sub: "u" };
  state.invoke.mockReset();
  state.log.mockReset();
});

describe("coming back from the sign-in page", () => {
  it("hands the state and the code on, and goes to the choice", async () => {
    answers({ slug: "oak", start: START });
    expect(await come({ state: STATE, code: "CODE", scope: "x" })).toBe(`${PAGE}?start=${START}`);
    expect(state.invoke.mock.calls[0]).toEqual([
      "fin-accounts",
      { body: { action: "return", state: STATE, code: "CODE" }, timeout: 30_000 },
    ]);
  });
  it("R1 a wrong or another person's state goes home and says so; a used or old one too", async () => {
    answers({ error: "unknown" });
    expect(await come({ state: STATE, code: "c" })).toBe("/app?notice=accounts_unknown");
    answers({ slug: "oak", error: "over" });
    expect(await come({ state: STATE, code: "c" })).toBe(`${PAGE}?problem=over`);
    state.invoke.mockClear();
    for (const bad of ["", "short", `${STATE}0`, STATE.toUpperCase()])
      expect(await come({ state: bad, code: "c" })).toBe("/app?notice=accounts_unknown");
    expect(state.invoke).not.toHaveBeenCalled();
  });
  it("nobody signed in: to sign in, which says why, without the code in the address", async () => {
    state.claims = null;
    expect(await come({ state: STATE, code: "CODE" })).toBe("/sign-in?notice=accounts_session");
    expect(state.invoke).not.toHaveBeenCalled();
  });
  it("R2 only ever to a page of this app, whatever is asked or answered", async () => {
    for (const data of [
      { slug: "//evil.example", start: START },
      { slug: "oak/../../evil", start: START },
      { slug: "oak?x=", start: START },
      { url: "https://evil.example" },
      "https://evil.example",
      null,
    ]) {
      answers(data);
      const extra = { next: "//evil.example", redirect_uri: "https://evil.example" };
      expect(await come({ state: STATE, code: "c", ...extra }, "https://evil.example")).toBe(
        `/app?notice=${typeof data === "object" && data ? "accounts_unknown" : "accounts_unreachable"}`,
      );
    }
    answers({ slug: "oak", start: "x&next=//evil.example" });
    expect(await come({ state: STATE, code: "c" })).toBe(`${PAGE}?problem=failed`);
    answers({ slug: "oak", error: "//evil.example" });
    expect(await come({ state: STATE, code: "c" })).toBe(`${PAGE}?problem=failed`);
  });
  it("R3 cancelled over there: the sign-in is closed and the page says so", async () => {
    answers({ slug: "oak", error: "cancelled" });
    expect(await come({ state: STATE, error: "access_denied", code: "c" })).toBe(
      `${PAGE}?problem=cancelled`,
    );
    expect(state.invoke.mock.calls[0][1].body).toEqual({
      action: "return",
      state: STATE,
      cancelled: true,
    });
  });
  it("the function can't be reached: home, which says so, and no code in the log", async () => {
    answers(null, Object.assign(new Error("CODE-SECRET"), { name: "FunctionsFetchError" }));
    expect(await come({ state: STATE, code: "CODE-SECRET" })).toBe(
      "/app?notice=accounts_unreachable",
    );
    state.invoke.mockRejectedValue(new Error("CODE-SECRET"));
    expect(await come({ state: STATE, code: "CODE-SECRET" })).toBe(
      "/app?notice=accounts_unreachable",
    );
    expect(JSON.stringify(state.log.mock.calls)).not.toMatch(/SECRET|aaaa/);
    expect(state.log).toHaveBeenCalledTimes(2);
  });
});
