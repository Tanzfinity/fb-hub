import { describe, expect, it } from "vitest";
import { leaves } from "./leave-guard";
import { keepsDraft } from "@/modules/rota/keeps-draft";

const click = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };
const here = "https://app.test/app/acme/rota?week=2027-01-04&view=week&day=2027-01-06&dept=all";
const same = (to: URL) => keepsDraft(to, { week: "2027-01-04", dept: "all" });
const go = (to: string, more = {}, mouse = {}) =>
  leaves({ ...click, ...mouse }, { href: to, target: "", download: false, ...more }, here, same);

describe("a link that loses unsaved shifts", () => {
  it("is another page, week, department filter or view", () => {
    expect(go("/app/acme/tasks")).toBe(true);
    expect(go("?week=2027-01-11&view=week&dept=all")).toBe(true);
    expect(go("?week=2027-01-04&view=week&dept=bar")).toBe(true);
    expect(go("?week=2027-01-04&view=day&dept=all")).toBe(true);
    expect(go("/app/acme/rota")).toBe(true);
  });
  it("is not a sort order, a place on the page, a download, a new tab or another site", () => {
    expect(go("?week=2027-01-04&view=week&dept=all&sort=name")).toBe(false);
    expect(go(`${here}#totals`)).toBe(false);
    expect(go("/app/acme/rota/export?week=2027-01-04", { download: true })).toBe(false);
    expect(go("/app/acme/tasks", { target: "_blank" })).toBe(false);
    expect(go("/app/acme/tasks", {}, { ctrlKey: true })).toBe(false);
    expect(go("https://example.com/")).toBe(false);
  });
});
