import { describe, expect, it } from "vitest";
import { parsePropertyChoice, resolveScope } from "./property-scope";

const a = { id: "6f1c1d3e-8a3b-4c4f-9a43-2a3a3f0e1a11", name: "Oakmere House" };
const b = { id: "0b9b6f53-2d1e-4b7e-8d8f-6f1d2c3b4a55", name: "Brasserie" };

describe("resolveScope", () => {
  it("covers every property when All properties was chosen and there are two", () => {
    expect(resolveScope("all", a, [a, b])).toEqual({ mode: "all", locationIds: [a.id, b.id] });
  });

  it("stays on one property when there is only one", () => {
    expect(resolveScope("all", a, [a])).toEqual({ mode: "one", locationIds: [a.id] });
  });

  it("uses the current property without the cookie", () => {
    expect(resolveScope(undefined, b, [a, b])).toEqual({ mode: "one", locationIds: [b.id] });
    expect(resolveScope("ALL", b, [a, b])).toEqual({ mode: "one", locationIds: [b.id] });
  });

  it("has no locations when there are no properties", () => {
    expect(resolveScope(undefined, null, [])).toEqual({ mode: "one", locationIds: [] });
    expect(resolveScope("all", null, [])).toEqual({ mode: "one", locationIds: [] });
  });
});

describe("parsePropertyChoice", () => {
  const mine = [a.id, b.id];
  it("accepts all and a property the person can use", () => {
    expect(parsePropertyChoice("all", mine)).toEqual({ kind: "all" });
    expect(parsePropertyChoice(a.id, mine)).toEqual({ kind: "one", id: a.id });
  });

  it("rejects anything else", () => {
    expect(parsePropertyChoice("ALL", mine)).toBeNull();
    expect(parsePropertyChoice("<script>", mine)).toBeNull();
    expect(parsePropertyChoice("1d1f8f6a-3c1b-4d2e-9f3a-7b6c5d4e3f21", mine)).toBeNull();
    expect(parsePropertyChoice(null, mine)).toBeNull();
    expect(parsePropertyChoice("", mine)).toBeNull();
  });
});
