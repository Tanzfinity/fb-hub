import { describe, expect, it } from "vitest";
import { activePhoneTab, phoneTabs, type PhoneTabLabels } from "./phone-tabs";
import { ALL_MODULES, buildNavFixture, NAV_FIXTURES } from "./test-nav-model";

const base = "/app/x";
const labels: PhoneTabLabels = {
  overview: "Overview",
  briefing: "Briefing",
  today: "Today",
  tasks: "Tasks",
  actionCentre: "Action Centre",
  approvals: "Approvals",
  myWork: "My work",
  rota: "Rota",
  more: "More",
};
const rel = (href: string) => (href === base ? "/" : href.slice(base.length));
const tabsOf = (name: keyof typeof NAV_FIXTURES) =>
  phoneTabs(buildNavFixture(NAV_FIXTURES[name]), base, labels);
const summary = (name: keyof typeof NAV_FIXTURES) =>
  tabsOf(name).map((t) => `${t.label} ${rel(t.href)}`);

/**
 * Tabs and destinations for each of the six N2.1 mixes. Managers (owner, 12/12/2026, approved
 * phone board): Overview, Today, Approvals, Rota, More; since Phase A4 (17/12/2026) My work takes
 * the Approvals tab's place, for approvers only; a missing tab lets the next of Rota and
 * Tasks (or the Action Centre) move up, never more than five.
 */
const EXPECTED: Record<keyof typeof NAV_FIXTURES, string[]> = {
  "(a) everything on, owner": [
    "Overview /",
    "Today /today",
    "My work /inbox",
    "Rota /rota",
    "More /more",
  ],
  "(b) frontline staff with a few modules": [
    "Overview /",
    "Briefing /briefings",
    "Rota /rota",
    "Tasks /tasks",
    "More /more",
  ],
  "(c) events on, no events permission": [
    "Overview /",
    "Today /today",
    "Rota /rota",
    "Action Centre /actions",
    "More /more",
  ],
  "(d) time_attendance without rota": [
    "Overview /",
    "Today /today",
    "My work /inbox",
    "Action Centre /actions",
    "More /more",
  ],
  "(e) one module only": ["Overview /", "Today /today", "Action Centre /actions", "More /more"],
  "(f) no optional modules (core only)": [
    "Overview /",
    "Today /today",
    "My work /inbox",
    "Action Centre /actions",
    "More /more",
  ],
};

describe("phone tabs", () => {
  it.each(Object.entries(EXPECTED))("%s", (name, expected) => {
    expect(summary(name as keyof typeof NAV_FIXTURES)).toEqual(expected);
  });

  it("puts the one My work count on the My work tab (Phase A4)", () => {
    const tab = tabsOf("(a) everything on, owner").find((t) => t.label === "My work");
    expect(tab?.liveBadge).toBe("inbox");
    expect(tab?.badge).toBeUndefined();
    expect(tab?.icon).toBe("inbox");
  });

  it("without Approvals, Rota moves up and Tasks follows it", () => {
    const tabs = tabsOf("(b) frontline staff with a few modules");
    expect(tabs[2].label).toBe("Rota");
    expect(tabs[2].href).toBe(`${base}/rota`);
    expect(tabs[3].label).toBe("Tasks");
    expect(tabs.map((t) => t.label)).not.toContain("Approvals");
  });

  it("the owner's bar is the approved board, with My work where Approvals was", () => {
    const tabs = tabsOf("(a) everything on, owner");
    expect(tabs.map((t) => t.label)).toEqual(["Overview", "Today", "My work", "Rota", "More"]);
  });

  it("the Today tab opens Today, labelled Today", () => {
    const tab = tabsOf("(a) everything on, owner")[1];
    expect([tab.label, rel(tab.href)]).toEqual(["Today", "/today"]);
  });

  it("falls back to the Briefing group's first page when there is no Today page", () => {
    const tab = tabsOf("(b) frontline staff with a few modules")[1];
    expect([tab.label, rel(tab.href)]).toEqual(["Briefing", "/briefings"]);
  });

  it("sends Briefing to Manager Assistant when it is the only Briefing page", () => {
    const tabs = phoneTabs(
      buildNavFixture({
        modules: ["assistant"],
        perms: ["assistant.ask"],
        frontline: true,
        approver: false,
        seeSettings: false,
      }),
      base,
      labels,
    );
    expect(tabs.map((t) => `${t.label} ${rel(t.href)}`)).toEqual([
      "Overview /",
      "managerAssistant /assistant",
      "Action Centre /actions",
      "More /more",
    ]);
  });

  it("leaves Briefing out when the Briefing group is empty", () => {
    const tabs = phoneTabs(
      buildNavFixture({
        modules: ["tasks"],
        perms: [],
        frontline: true,
        approver: false,
        seeSettings: false,
      }),
      base,
      labels,
    );
    expect(tabs.map((t) => t.label)).toEqual(["Overview", "Tasks", "More"]);
  });

  it("never has more than five tabs", () => {
    for (const fixture of Object.values(NAV_FIXTURES))
      expect(phoneTabs(buildNavFixture(fixture), base, labels).length).toBeLessThanOrEqual(5);
    const all = buildNavFixture({ ...NAV_FIXTURES["(a) everything on, owner"] });
    expect(ALL_MODULES.length).toBeGreaterThan(5);
    expect(phoneTabs(all, base, labels)).toHaveLength(5);
  });
});

describe("the lit phone tab", () => {
  const tabs = tabsOf("(a) everything on, owner");
  const lit = (path: string) => tabs[activePhoneTab(tabs, base + path)]?.label ?? null;

  it("lights the tab for its own pages", () => {
    expect(lit("")).toBe("Overview");
    expect(lit("/today")).toBe("Today");
    expect(lit("/briefings/new")).toBe("Today");
    expect(lit("/assistant")).toBe("Today");
    expect(lit("/rota/me")).toBe("Rota");
    expect(lit("/inbox")).toBe("My work");
    expect(lit("/approvals")).toBe("My work");
    expect(lit("/more")).toBe("More");
  });

  it("lights Rota and its sub-pages on the frontline bar", () => {
    const front = tabsOf("(b) frontline staff with a few modules");
    const at = (path: string) => front[activePhoneTab(front, base + path)]?.label;
    expect(at("/rota")).toBe("Rota");
    expect(at("/rota/me")).toBe("Rota");
    expect(at("/rota/leave")).toBe("Rota");
    expect(at("/rota/shifts/3")).toBe("Rota");
    expect(at("/stock")).toBe("More");
  });

  it("lights More for pages without a tab of their own", () => {
    expect(lit("/tasks/1")).toBe("More");
    expect(lit("/settings/locations")).toBe("More");
    expect(lit("/actions")).toBe("More");
  });

  it("lights Action Centre when it stands in for Tasks", () => {
    const core = tabsOf("(f) no optional modules (core only)");
    expect(core[activePhoneTab(core, `${base}/actions/1`)].label).toBe("Action Centre");
  });

  it("lights nothing outside the workspace", () => {
    expect(activePhoneTab(tabs, "/account/security")).toBe(-1);
  });
});

describe("the staff tab set (workspace level staff)", () => {
  const staffLabels: PhoneTabLabels = {
    ...labels,
    today: "Today",
    rota: "Rota",
    checklists: "Checklists",
    me: "Me",
    clock: "Clock",
  };
  const staffTabs = (fixture: Parameters<typeof buildNavFixture>[0]) =>
    phoneTabs(buildNavFixture(fixture), base, staffLabels, { level: "staff" }).map(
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
    const mgmt = phoneTabs(buildNavFixture(fixture), base, staffLabels, { level: "management" });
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
      staffLabels,
      { level: "staff" },
    );
    expect(tabs.length).toBeLessThanOrEqual(4);
    expect(tabs.map((t) => t.label)).not.toContain("Approvals");
  });

  it("lights Rota on rota sub-pages but not on Timesheets, and Me on any other page", () => {
    const tabs = phoneTabs(
      buildNavFixture(NAV_FIXTURES["(b) frontline staff with a few modules"]),
      base,
      staffLabels,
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
