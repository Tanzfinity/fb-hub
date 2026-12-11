import { describe, expect, it } from "vitest";
import { safeFetch } from "./safe-fetch.ts";

const allow = new Set(["www.gov.uk"]);

function fakeFetch(responses: Record<string, () => Response>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const impl = async (url: string | URL | Request, init?: RequestInit) => {
    const key = String(url);
    calls.push({ url: key, init });
    const make = responses[key];
    if (!make) throw new Error("unexpected fetch " + key);
    return make();
  };
  return { impl: impl as typeof fetch, calls };
}

describe("safeFetch", () => {
  it("refuses hosts outside the allow-list, IP literals and http before fetching", async () => {
    const { impl, calls } = fakeFetch({});
    expect(await safeFetch("http://169.254.169.254/", allow, { fetchImpl: impl })).toEqual({
      error: "blocked_host",
    });
    expect(
      await safeFetch("https://169.254.169.254/", new Set(["169.254.169.254"]), {
        fetchImpl: impl,
      }),
    ).toEqual({ error: "blocked_host" });
    expect(await safeFetch("https://example.com/", allow, { fetchImpl: impl })).toEqual({
      error: "blocked_host",
    });
    expect(await safeFetch("http://www.gov.uk/x", allow, { fetchImpl: impl })).toEqual({
      error: "blocked_host",
    });
    expect(calls).toHaveLength(0);
  });

  it("sends a generic identifying user agent and no cookies", async () => {
    const { impl, calls } = fakeFetch({
      "https://www.gov.uk/a": () => new Response("ok", { status: 200 }),
    });
    await safeFetch("https://www.gov.uk/a", allow, { fetchImpl: impl });
    const headers = calls[0].init?.headers as Record<string, string>;
    expect(headers["user-agent"]).toMatch(/^TaventraHub-RegulatoryMonitor\/1\.0/);
    expect(calls[0].init?.credentials).toBe("omit");
  });

  it("follows a redirect on the same host, refuses one to another host", async () => {
    const { impl } = fakeFetch({
      "https://www.gov.uk/a": () =>
        new Response(null, { status: 301, headers: { location: "/b" } }),
      "https://www.gov.uk/b": () =>
        new Response("ok", { status: 200, headers: { "content-type": "text/plain" } }),
      "https://www.gov.uk/c": () =>
        new Response(null, { status: 302, headers: { location: "https://evil.example/x" } }),
    });
    expect(await safeFetch("https://www.gov.uk/a", allow, { fetchImpl: impl })).toEqual({
      status: 200,
      type: "text/plain",
      body: "ok",
    });
    expect(await safeFetch("https://www.gov.uk/c", allow, { fetchImpl: impl })).toEqual({
      error: "redirect_off_host",
      status: 302,
    });
  });

  it("sends no cookies, asks for manual redirects and reports HTTP errors", async () => {
    const { impl, calls } = fakeFetch({
      "https://www.gov.uk/x": () => new Response("no", { status: 403 }),
    });
    expect(await safeFetch("https://www.gov.uk/x", allow, { fetchImpl: impl })).toEqual({
      error: "http",
      status: 403,
    });
    expect(calls[0].init?.redirect).toBe("manual");
    expect(calls[0].init?.credentials).toBe("omit");
  });

  it("stops a body over the size cap", async () => {
    const { impl } = fakeFetch({
      "https://www.gov.uk/big": () => new Response("x".repeat(2000), { status: 200 }),
    });
    expect(
      await safeFetch("https://www.gov.uk/big", allow, { fetchImpl: impl, maxBytes: 1000 }),
    ).toEqual({ error: "too_large" });
  });

  it("turns an abort into a timeout", async () => {
    const impl = ((_u: string, init?: RequestInit) =>
      new Promise((_r, reject) => {
        init?.signal?.addEventListener("abort", () =>
          reject(new DOMException("aborted", "AbortError")),
        );
      })) as unknown as typeof fetch;
    expect(
      await safeFetch("https://www.gov.uk/slow", allow, { fetchImpl: impl, timeoutMs: 20 }),
    ).toEqual({ error: "timeout" });
  });
});
