import { describe, expect, it } from "vitest";
import { activePhoneTab, phoneTabs, type PhoneTabLabels } from "./phone-tabs";
import { buildNavFixture, NAV_FIXTURES } from "./test-nav-model";

const base = "/app/x";
const labels: PhoneTabLabels = {
  home: "Home",
  today: "Today",
  tasks: "Tasks",
  myWork: "My work",
  rota: "Rota",
  menu: "Menu",
  checklists: "Checklists",
  me: "Me",
  clock: "Clock",
};
const rel = (href: string) => (href === base ? "/" : href.slice(base.length));
const tabsOf = (name: keyof typeof NAV_FIXTURES) =>
  phoneTabs(buildNavFixture(NAV_FIXTURES[name]), base, labels);
const summary = (name: keyof typeof NAV_FIXTURES) =>
  tabsOf(name).map((t) => `${t.label} ${rel(t.href)}`);

describe("phone tabs", () => {
  it("a manager gets Home, My work, Rota, Menu", () => {
    expect(summary("(a) everything on, owner")).toEqual([
      "Home /",
      "My work /inbox",
      "Rota /rota/today",
      "Menu /more",
    ]);
  });

  it("without the Rota module: Home, My work, Menu", () => {
    for (const name of ["(d) time_attendance without rota", "(e) one module only"] as const)
      expect(summary(name)).toEqual(["Home /", "My work /inbox", "Menu /more"]);
  });

  it("My work carries the one red number", () => {
    expect(tabsOf("(a) everything on, owner")[1].liveBadge).toBe("inbox");
  });
});

describe("the lit phone tab", () => {
  const tabs = tabsOf("(a) everything on, owner");
  const lit = (path: string) => tabs[activePhoneTab(tabs, base + path)]?.label ?? null;

  it("lights the tab for its own pages", () => {
    expect(lit("")).toBe("Home");
    expect(lit("/inbox")).toBe("My work");
    for (const p of ["/rota/today", "/rota", "/rota/me", "/rota/leave", "/rota/shifts/3"])
      expect(lit(p), p).toBe("Rota");
    expect(lit("/more")).toBe("Menu");
  });

  it("Approvals, Action Centre and Today light the My work, My work and Home tabs", () => {
    expect(lit("/approvals")).toBe("My work");
    expect(lit("/actions/1")).toBe("My work");
    expect(lit("/notifications")).toBe("My work");
    expect(lit("/today")).toBe("Home");
  });

  it("lights Menu for pages without a tab of their own", () => {
    for (const p of ["/tasks/1", "/settings/locations", "/stock", "/rota/timesheets"])
      expect(lit(p), p).toBe("Menu");
  });

  it("lights nothing outside the workspace", () => {
    expect(activePhoneTab(tabs, "/account/security")).toBe(-1);
  });
});

describe("the staff tab set (workspace level staff)", () => {
  const staffTabs = (fixture: Parameters<typeof buildNavFixture>[0]) =>
    phoneTabs(buildNavFixture(fixture), base, labels, { level: "staff" }).map(
      (t) => `${t.label} ${rel(t.href)}`,
    );

  it("Today, Rota (their shifts), Checklists and Me (owner's minimal staff layout, 18/12/2026)", () => {
    expect(
      staffTabs({
        modules: ["rota", "daily_operations", "tasks", "briefings"],
        perms: ["checklists.complete"],
        frontline: true,
        approver: false,
        seeSettings: false,
      }),
    ).toEqual(["Today /", "Rota /rota/me", "Checklists /checklists", "Me /me"]);
  });

  it("is chosen by the level: the same menu at management level gets the manager set", () => {
    const fixture = NAV_FIXTURES["(b) frontline staff with a few modules"];
    const mgmt = phoneTabs(buildNavFixture(fixture), base, labels, { level: "management" });
    expect(mgmt.map((t) => t.label)).not.toContain("Me");
  });

  it("a missing tab lets Tasks, then Clock, move up; Me is always last", () => {
    expect(
      staffTabs({
        modules: ["tasks", "briefings", "time_attendance"],
        perms: ["time.clock"],
        frontline: true,
        approver: false,
        seeSettings: false,
      }),
    ).toEqual(["Today /", "Tasks /tasks", "Clock /clock", "Me /me"]);
  });

  it("never offers Approvals to staff, and never more than four tabs", () => {
    const tabs = phoneTabs(
      buildNavFixture({ ...NAV_FIXTURES["(a) everything on, owner"] }),
      base,
      labels,
      { level: "staff" },
    );
    expect(tabs.length).toBeLessThanOrEqual(4);
    expect(tabs.map((t) => t.label)).not.toContain("Approvals");
  });

  it("lights Rota on rota sub-pages but not on Timesheets, and Me on any other page", () => {
    const tabs = phoneTabs(
      buildNavFixture(NAV_FIXTURES["(b) frontline staff with a few modules"]),
      base,
      labels,
      { level: "staff" },
    );
    const at = (path: string) => tabs[activePhoneTab(tabs, base + path)]?.label;
    expect(at("/rota/me")).toBe("Rota");
    expect(at("/rota/leave")).toBe("Rota");
    expect(at("/rota/timesheets")).toBe("Me");
    expect(at("/requests/new")).toBe("Me");
    expect(at("/me")).toBe("Me");
  });
});
