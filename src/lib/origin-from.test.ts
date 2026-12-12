import { describe, expect, it } from "vitest";
import { originFrom } from "./origin-from";

const h = (o: Record<string, string>) => new Headers(o);
const FALLBACK = "http://localhost:3000";

describe("originFrom (links shown in the app use the address the manager is on)", () => {
  it("uses the forwarded host and protocol on Vercel", () => {
    expect(
      originFrom(
        h({ "x-forwarded-host": "fb-hub-eight.vercel.app", "x-forwarded-proto": "https" }),
        FALLBACK,
      ),
    ).toBe("https://fb-hub-eight.vercel.app");
  });
  it("uses the host header when nothing is forwarded (local server: http)", () => {
    expect(originFrom(h({ host: "localhost:3000" }), "https://example.com")).toBe(
      "http://localhost:3000",
    );
  });
  it("defaults to https for a public host without a protocol header", () => {
    expect(originFrom(h({ host: "app.example.co.uk" }), FALLBACK)).toBe(
      "https://app.example.co.uk",
    );
  });
  it("takes the first value of a forwarded list", () => {
    expect(
      originFrom(
        h({
          "x-forwarded-host": "a.example.com, b.example.com",
          "x-forwarded-proto": "https,http",
        }),
        FALLBACK,
      ),
    ).toBe("https://a.example.com");
  });
  it("falls back when the host is missing or not a plain host name", () => {
    expect(originFrom(h({}), FALLBACK)).toBe(FALLBACK);
    expect(originFrom(h({ host: "evil.com/path" }), FALLBACK)).toBe(FALLBACK);
    expect(originFrom(h({ host: "a b" }), FALLBACK)).toBe(FALLBACK);
  });
  it("ignores an unknown protocol", () => {
    expect(
      originFrom(h({ host: "x.example.com", "x-forwarded-proto": "javascript" }), FALLBACK),
    ).toBe("https://x.example.com");
  });
});
