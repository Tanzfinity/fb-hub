import { describe, expect, it } from "vitest";
import { canonicalUrl, isOfficialHost } from "./canonical.ts";

describe("canonicalUrl", () => {
  it("lower-cases the host and drops tracking, fragment and trailing slash", () => {
    expect(canonicalUrl("https://WWW.GOV.UK/guidance/x/?utm_source=a#s")).toBe(
      "https://www.gov.uk/guidance/x",
    );
    expect(canonicalUrl("https://www.gov.uk/guidance/x?fbclid=1&utm_medium=b")).toBe(
      "https://www.gov.uk/guidance/x",
    );
  });

  it("keeps other query parameters, sorted", () => {
    expect(canonicalUrl("https://www.gov.uk/search?b=2&a=1")).toBe(
      "https://www.gov.uk/search?a=1&b=2",
    );
  });

  it("treats the same page reached two ways as one address", () => {
    const a = canonicalUrl("https://www.gov.uk/guidance/food-business-registration/");
    const b = canonicalUrl("https://www.GOV.uk/guidance/food-business-registration?utm_campaign=x");
    expect(a).toBe(b);
  });

  it("refuses http, other schemes, bad input and non-official hosts", () => {
    expect(canonicalUrl("http://www.gov.uk/x")).toBeNull();
    expect(canonicalUrl("javascript:alert(1)")).toBeNull();
    expect(canonicalUrl("not a url")).toBeNull();
    expect(canonicalUrl("https://www.gov.uk.evil.example/x")).toBeNull();
    expect(canonicalUrl("https://example.com/x")).toBeNull();
    expect(canonicalUrl("https://user:pw@www.gov.uk/x")).toBeNull();
    expect(canonicalUrl("https://www.gov.uk:8443/x")).toBeNull();
  });
});

describe("isOfficialHost", () => {
  it("accepts UK government and named regulator hosts", () => {
    for (const h of [
      "www.gov.uk",
      "www.legislation.gov.uk",
      "www.food.gov.uk",
      "www.gov.scot",
      "www.gov.wales",
      "ico.org.uk",
      "www.acas.org.uk",
    ]) {
      expect(isOfficialHost(h)).toBe(true);
    }
  });
  it("refuses look-alikes and IP addresses", () => {
    for (const h of [
      "gov.uk.example.com",
      "evilgov.uk",
      "127.0.0.1",
      "[::1]",
      "169.254.169.254",
      "notico.org.uk",
    ]) {
      expect(isOfficialHost(h)).toBe(false);
    }
  });
});
