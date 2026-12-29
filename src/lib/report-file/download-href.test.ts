import { describe, expect, it } from "vitest";
import { downloadHref } from "./download-href";

describe("downloadHref", () => {
  const base = "/app/oak/finance/cash-flow/download";
  it("starts the query when the address has none (Cash flow with one company)", () => {
    expect(downloadHref(base, "xlsx")).toBe(`${base}?format=xlsx`);
    expect(downloadHref(`${base}?`, "pdf")).toBe(`${base}?format=pdf`);
  });
  it("adds to the query when there is one", () => {
    expect(downloadHref(`${base}?company=c1&property=all`, "csv")).toBe(
      `${base}?company=c1&property=all&format=csv`,
    );
  });
  it("keeps names and values that need escaping, and repeated names", () => {
    const q = new URL(downloadHref(`${base}?who=Tom%20%26%20Jo&d=1&d=2`, "csv"), "http://x")
      .searchParams;
    expect(q.get("who")).toBe("Tom & Jo");
    expect(q.getAll("d")).toEqual(["1", "2"]);
    expect(q.get("format")).toBe("csv");
  });
  it("asks for one format only", () => {
    expect(downloadHref(`${base}?format=pdf`, "csv")).toBe(`${base}?format=csv`);
  });
});
