import { describe, expect, it } from "vitest";
import type { PermissionKey } from "@/core/permissions";
import {
  activeGroup,
  flattenNav,
  navItemsFor,
  shapeNav,
  type NavGroupKey,
  type NavModel,
} from "./nav-model";

const base = "/app/x";
const t = (key: string) => key;
const groupLabels: Record<NavGroupKey, string> = {
  shift: "groups.shift",
  safety: "groups.safety",
  people: "groups.people",
  property: "groups.property",
  knowHow: "groups.knowHow",
  reports: "groups.reports",
};

const ALL_MODULES = [
  "tasks",
  "daily_operations",
  "briefings",
  "incidents",
  "handovers",
  "food_safety",
  "allergens",
  "audits",
  "rota",
  "time_attendance",
  "staff",
  "maintenance",
  "stock",
  "events",
  "sop_library",
  "assistant",
  "reporting",
];

function build(
  opts: {
    modules?: string[];
    perms?: string[];
    frontline?: boolean;
    approver?: boolean;
    approvalsBadge?: number;
    seeSettings?: boolean;
  } = {},
): NavModel {
  const perms = new Set(opts.perms ?? []);
  return shapeNav(
    navItemsFor({
      base,
      modules: new Set(opts.modules ?? ALL_MODULES),
      can: (p: PermissionKey) => perms.has(p),
      frontline: opts.frontline ?? false,
      approver: opts.approver ?? true,
      approvalsBadge: opts.approvalsBadge,
      seeSettings: opts.seeSettings ?? true,
      t,
    }),
    groupLabels,
  );
}

const everything = () =>
  build({
    perms: [
      "audits.conduct",
      "stock.count",
      "time.clock",
      "time.manage",
      "assistant.ask",
      "reports.view",
      "locations.manage",
    ],
    approvalsBadge: 13,
  });

const labels = (items: { label: string }[]) => items.map((i) => i.label);

describe("navigation model", () => {
  it("groups every page for someone with everything", () => {
    const model = everything();
    expect(labels(model.pinned)).toEqual(["overview", "today", "approvals"]);
    const groups = model.entries.filter((e) => e.kind === "group");
    expect(groups.map((g) => g.key)).toEqual(["shift", "safety", "people", "property", "knowHow"]);
    expect(groups.map((g) => g.items.length)).toEqual([3, 3, 4, 3, 2]);
    expect(labels(groups[0].items)).toEqual(["workflows", "briefings", "incidents"]);
    expect(labels(groups[1].items)).toEqual(["foodSafety", "allergens", "audits"]);
    expect(labels(groups[2].items)).toEqual(["rota", "clock", "timesheets", "workforce"]);
    expect(labels(groups[3].items)).toEqual(["maintenance", "stock", "events"]);
    expect(labels(groups[4].items)).toEqual(["knowledge", "assistant"]);
    expect(groups[0].label).toBe("groups.shift");
    const last = model.entries[model.entries.length - 1];
    expect(last.kind).toBe("link");
    expect(last.kind === "link" && last.item.href).toBe(`${base}/reports`);
    expect(labels(model.footer)).toEqual(["properties", "settings", "help"]);
    expect(model.pinned[2].badge).toBe(13);
  });

  it("shows only what one module allows", () => {
    const model = build({ modules: ["daily_operations"], approver: false, seeSettings: false });
    expect(labels(model.pinned)).toEqual(["overview", "today"]);
    expect(model.entries).toHaveLength(1);
    const only = model.entries[0];
    expect(only.kind).toBe("link");
    expect(only.kind === "link" && only.item.href).toBe(`${base}/checklists`);
    expect(labels(model.footer)).toEqual(["help"]);
  });

  it("leaves out Today for frontline staff and Approvals for non-approvers", () => {
    const model = build({ frontline: true, approver: false });
    expect(labels(model.pinned)).toEqual(["overview"]);
  });

  it("gives no badge for zero approvals", () => {
    const model = build({ approvalsBadge: 0 });
    expect(model.pinned.find((i) => i.label === "approvals")?.badge).toBeUndefined();
  });

  it("keeps the permission conditions on modules", () => {
    const flat = labels(flattenNav(build({ perms: ["time.clock"] })));
    expect(flat).not.toContain("audits");
    expect(flat).not.toContain("stock");
    expect(flat).not.toContain("reports");
    expect(flat).not.toContain("assistant");
    expect(flat).toContain("clock");
    expect(flat).not.toContain("timesheets");
    expect(flat).not.toContain("properties");
  });

  it("keeps exclude and match rules and marks Help as external", () => {
    const model = everything();
    const flat = flattenNav(model, { includeExternal: true });
    const rota = flat.find((i) => i.label === "rota");
    expect(rota?.exclude).toEqual([`${base}/rota/timesheets`, `${base}/rota/clocking`]);
    const timesheets = flat.find((i) => i.label === "timesheets");
    expect(timesheets?.match).toEqual([`${base}/rota/clocking`]);
    const settings = flat.find((i) => i.label === "settings");
    expect(settings?.exclude).toEqual([`${base}/settings/locations`]);
    const help = model.footer.find((i) => i.label === "help");
    expect(help?.href).toBe("/help");
    expect(help && "external" in help && help.external).toBe(true);
    const tasks = flat.find((i) => i.label === "workflows");
    expect(tasks?.href).toBe(`${base}/tasks`);
    expect(tasks?.match).toEqual([`${base}/tasks`, `${base}/checklists`, `${base}/actions`]);
  });

  it("uses the handover route when incidents are off", () => {
    const flat = flattenNav(build({ modules: ["handovers"] }));
    expect(flat.find((i) => i.label === "incidents")?.href).toBe(`${base}/handovers`);
    expect(flat.find((i) => i.label === "workflows")?.href).toBe(`${base}/actions`);
  });

  it("finds the group holding the current page", () => {
    const model = everything();
    expect(activeGroup(model, `${base}/rota/timesheets`)).toBe("people");
    expect(activeGroup(model, `${base}/rota`)).toBe("people");
    expect(activeGroup(model, `${base}/food-safety/temperatures`)).toBe("safety");
    expect(activeGroup(model, base)).toBeNull();
    expect(activeGroup(model, `${base}/reports`)).toBeNull();
  });

  it("leaves Help out of the flat list unless asked", () => {
    const model = everything();
    expect(labels(flattenNav(model))).not.toContain("help");
    expect(labels(flattenNav(model, { includeExternal: true }))).toContain("help");
    expect(labels(flattenNav(model)).slice(0, 4)).toEqual([
      "overview",
      "today",
      "approvals",
      "workflows",
    ]);
  });
});
