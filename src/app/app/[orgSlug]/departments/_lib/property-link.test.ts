import { describe, expect, it } from "vitest";
import { linkAddress, viaProperty } from "./property-link";

const base = "/app/x";
const at = { base, deptId: "d1", locationId: "l1" };
const page = `${base}/spa/appointments/a`;

describe("linkAddress", () => {
  it("sends a page of the business through the property switch", () => {
    expect(linkAddress(at, page, false)).toBe(viaProperty(base, "d1", "l1", page));
  });
  it("leaves the click that a drag leaves behind to the diary", () => {
    expect(linkAddress(at, page, true)).toBeNull();
    expect(linkAddress(at, viaProperty(base, "d1", "l1", page), true)).toBeNull();
  });
  it("still takes a link it has already rewritten (a right-click, then a click)", () => {
    const rewritten = viaProperty(base, "d1", "l1", page);
    expect(linkAddress(at, rewritten, false)).toBe(rewritten);
  });
  it("leaves other links alone", () => {
    for (const href of [null, "", "#top", "https://example.com/", "/app/other/spa", "mailto:a@b.c"])
      expect(linkAddress(at, href, false)).toBeNull();
    expect(linkAddress(at, `${base}/departments/d2/open?at=l2&to=x`, false)).toBeNull();
  });
});
