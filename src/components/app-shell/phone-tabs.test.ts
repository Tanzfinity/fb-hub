import { describe, expect, it } from "vitest";
import { activePhoneTab, phoneTabs, type PhoneTabLabels } from "./phone-tabs";
import { ALL_MODULES, buildNavFixture, NAV_FIXTURES } from "./test-nav-model";

const base = "/app/x";
const labels: PhoneTabLabels = {
  overview: "Overview",
  briefing: "Briefing",
  tasks: "Tasks",
  actionCentre: "Action Centre",
  approvals: "Approvals",
  rota: "Rota",
  more: "More",
};
const rel = (href: string) => (href === base ? "/" : href.slice(base.length));
const tabsOf = (name: keyof typeof NAV_FIXTURES) =>
  phoneTabs(buildNavFixture(NAV_FIXTURES[name]), base, labels);
const summary = (name: keyof typeof NAV_FIXTURES) =>
  tabsOf(name).map((t) => `${t.label} ${rel(t.href)}`);

/** Tabs and destinations for each of the six N2.1 mixes. */
const EXPECTED: Record<keyof typeof NAV_FIXTURES, string[]> = {
  "(a) everything on, owner": [
    "Overview /",
    "Briefing /briefings",
    "Tasks /tasks",
    "Approvals /approvals",
    "More /more",
  ],
  "(b) frontline staff with a few modules": [
    "Overview /",
    "Briefing /briefings",
    "Tasks /tasks",
    "Rota /rota",
    "More /more",
  ],
  "(c) events on, no events permission": [
    "Overview /",
    "today /today",
    "Action Centre /actions",
    "Rota /rota",
    "More /more",
  ],
  "(d) time_attendance without rota": [
    "Overview /",
    "today /today",
    "Action Centre /actions",
    "Approvals /approvals",
    "More /more",
  ],
  "(e) one module only": ["Overview /", "today /today", "Action Centre /actions", "More /more"],
  "(f) no optional modules (core only)": [
    "Overview /",
    "today /today",
    "Action Centre /actions",
    "Approvals /approvals",
    "More /more",
  ],
};

describe("phone tabs", () => {
  it.each(Object.entries(EXPECTED))("%s", (name, expected) => {
    expect(summary(name as keyof typeof NAV_FIXTURES)).toEqual(expected);
  });

  it("keeps the existing approvals count on the Approvals tab", () => {
    const approvals = tabsOf("(a) everything on, owner").find((t) => t.label === "Approvals");
    expect(approvals?.badge).toBe(13);
    const none = tabsOf("(d) time_attendance without rota").find((t) => t.label === "Approvals");
    expect(none?.badge).toBeUndefined();
  });

  it("frontline tab bar has Rota as the fourth tab", () => {
    const tabs = tabsOf("(b) frontline staff with a few modules");
    expect(tabs[3].label).toBe("Rota");
    expect(tabs[3].href).toBe(`${base}/rota`);
    expect(tabs.map((t) => t.label)).not.toContain("Approvals");
  });

  it("approver tab bar keeps Approvals", () => {
    const tabs = tabsOf("(a) everything on, owner");
    expect(tabs[3].label).toBe("Approvals");
    expect(tabs.map((t) => t.label)).not.toContain("Rota");
  });

  it("Briefing tab opens /briefings and is labelled Briefing", () => {
    const tab = tabsOf("(a) everything on, owner")[1];
    expect([tab.label, rel(tab.href)]).toEqual(["Briefing", "/briefings"]);
  });

  it("Briefing tab label matches its page when there is no Briefings page", () => {
    const tab = tabsOf("(c) events on, no events permission")[1];
    expect([tab.label, rel(tab.href)]).toEqual(["today", "/today"]);
    const only = tabsOf("(e) one module only")[1];
    expect([only.label, rel(only.href)]).toEqual(["today", "/today"]);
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
    expect(lit("/today")).toBe("Briefing");
    expect(lit("/briefings/new")).toBe("Briefing");
    expect(lit("/assistant")).toBe("Briefing");
    expect(lit("/tasks/1")).toBe("Tasks");
    expect(lit("/approvals")).toBe("Approvals");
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
    expect(lit("/rota")).toBe("More");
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
