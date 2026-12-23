import { describe, expect, it } from "vitest";
import { buildCsp, newNonce } from "./csp";

describe("buildCsp", () => {
  it("allows scripts only with the nonce in production", () => {
    const csp = buildCsp("abc123", false);
    const script = csp.split("; ").find((d) => d.startsWith("script-src"))!;
    expect(script).toBe("script-src 'self' 'nonce-abc123' 'strict-dynamic'");
    expect(script).not.toContain("unsafe-inline");
    expect(script).not.toContain("unsafe-eval");
    expect(csp).toContain("upgrade-insecure-requests");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
  });

  it("allows eval in development only", () => {
    expect(buildCsp("n", true)).toContain("'unsafe-eval'");
    expect(buildCsp("n", true)).not.toContain("upgrade-insecure-requests");
  });
});

describe("frame-ancestors", () => {
  it("lists exactly the websites given, and otherwise none", () => {
    const sites = ["https://hotel.co.uk", "https://www.hotel.co.uk"];
    expect(buildCsp("n", false, undefined, sites).split("; ")).toContain(
      "frame-ancestors https://hotel.co.uk https://www.hotel.co.uk",
    );
    expect(buildCsp("n", false, undefined, []).split("; ")).toContain("frame-ancestors 'none'");
  });
});

describe("upgrade-insecure-requests on a local production server", () => {
  it("is left out for plain-http localhost, so the local build can be tested", () => {
    expect(buildCsp("n", false, "http://localhost:3000")).not.toContain(
      "upgrade-insecure-requests",
    );
    expect(buildCsp("n", false, "http://127.0.0.1:3000")).not.toContain(
      "upgrade-insecure-requests",
    );
  });

  it("stays for every other origin", () => {
    expect(buildCsp("n", false, "https://fb-hub.vercel.app")).toContain(
      "upgrade-insecure-requests",
    );
    expect(buildCsp("n", false, "http://example.com")).toContain("upgrade-insecure-requests");
    expect(buildCsp("n", false, "https://localhost:3000")).toContain("upgrade-insecure-requests");
  });
});

describe("newNonce", () => {
  it("is random and base64", () => {
    const a = newNonce();
    expect(a).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    expect(newNonce()).not.toBe(a);
  });
});
