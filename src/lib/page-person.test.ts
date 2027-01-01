import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pagePerson } from "./page-person";

const sent = vi.fn(
  async (...call: [RequestInfo | URL, RequestInit?]) => new Response(String(call.length)),
);
const headerOf = (i: number) => new Headers(sent.mock.calls[i]![1]?.headers).get("x-page-person");
const action = { method: "POST", headers: { "next-action": "abc" } };

describe("pagePerson", () => {
  beforeEach(() => {
    sent.mockClear();
    vi.stubGlobal("window", { fetch: sent });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("every server action of the page says whose page it is, and nothing else does", async () => {
    const leave = pagePerson("anna");
    await window.fetch("/app/x", action);
    await window.fetch("/app/x", { method: "POST" });
    await window.fetch("https://storage.test/p.jpg");
    expect([0, 1, 2].map(headerOf)).toEqual(["anna", null, null]);
    expect(new Headers(sent.mock.calls[0]![1]?.headers).get("next-action")).toBe("abc");
    leave();
    await window.fetch("/app/x", action);
    expect(headerOf(3)).toBeNull();
  });

  it("a page inside another one keeps the person of the outer one until it is left", async () => {
    const outer = pagePerson("anna");
    const inner = pagePerson("ben");
    await window.fetch("/app/x", action);
    expect(headerOf(0)).toBe("anna");
    inner();
    await window.fetch("/app/x", action);
    expect(headerOf(1)).toBe("anna");
    outer();
  });
});
