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
    "Briefing /today",
    "Tasks /tasks",
    "Approvals /approvals",
    "More /more",
  ],
  "(b) frontline staff with a few modules": [
    "Overview /",
    "Briefing /briefings",
    "Tasks /tasks",
    "More /more",
  ],
  "(c) events on, no events permission": [
    "Overview /",
    "Briefing /today",
    "Action Centre /actions",
    "More /more",
  ],
  "(d) time_attendance without rota": [
    "Overview /",
    "Briefing /today",
    "Action Centre /actions",
    "Approvals /approvals",
    "More /more",
  ],
  "(e) one module only": ["Overview /", "Briefing /today", "Action Centre /actions", "More /more"],
  "(f) no optional modules (core only)": [
    "Overview /",
    "Briefing /today",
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
      "Briefing /assistant",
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
