import { describe, expect, it } from "vitest";
import { SEARCH_KINDS, searchHref } from "./search";

const base = "/app/x";
const opts = { manageChecklists: true, stock: true };

describe("searchHref", () => {
  it("gives every kind a link inside the workspace", () => {
    for (const kind of SEARCH_KINDS) {
      const href = searchHref(kind, "id1", base, opts);
      expect(href.startsWith(`${base}/`), kind).toBe(true);
    }
  });

  it("opens each record on its own page", () => {
    expect(searchHref("tasks", "t1", base, opts)).toBe("/app/x/tasks/t1");
    expect(searchHref("procedures", "s1", base, opts)).toBe("/app/x/sops/s1");
    expect(searchHref("events", "e1", base, opts)).toBe("/app/x/events/e1");
    expect(searchHref("maintenance", "j1", base, opts)).toBe("/app/x/maintenance/j1");
    expect(searchHref("issues", "i1", base, opts)).toBe("/app/x/issues/i1");
    expect(searchHref("stock_items", "i1", base, opts)).toBe("/app/x/stock/items/i1");
    expect(searchHref("audits", "a1", base, opts)).toBe("/app/x/audits/templates/a1");
    expect(searchHref("rooms", "r1", base, opts)).toBe("/app/x/housekeeping/rooms/r1");
    expect(searchHref("licences", "l1", base, opts)).toBe("/app/x/regulatory/licences/l1");
  });

  it("sends spa treatments to the treatments list (they have no page of their own)", () => {
    expect(searchHref("treatments", "t1", base, opts)).toBe("/app/x/spa/treatments");
  });

  it("opens checklist templates only for people who manage them", () => {
    expect(searchHref("checklists", "c1", base, opts)).toBe("/app/x/checklists/templates/c1");
    expect(searchHref("checklists", "c1", base, { ...opts, manageChecklists: false })).toBe(
      "/app/x/checklists",
    );
  });

  it("opens suppliers in Stock, or in Food safety when Stock is off", () => {
    expect(searchHref("suppliers", "s1", base, opts)).toBe("/app/x/stock/suppliers/s1");
    expect(searchHref("suppliers", "s1", base, { ...opts, stock: false })).toBe(
      "/app/x/food-safety/suppliers/s1",
    );
  });

  it("does not put a raw id into the path unescaped", () => {
    expect(searchHref("tasks", "a/b?c", base, opts)).toBe("/app/x/tasks/a%2Fb%3Fc");
  });
});
