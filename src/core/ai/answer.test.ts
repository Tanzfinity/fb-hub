import { describe, expect, it } from "vitest";
import { figuresIn, guardStatements, type GuardContext, type Statement } from "./answer";

// The review's probe: a due date with a time, and a count of three open items.
const ctx = (data: unknown = { due: "08/12/2026 14:30", open_items: 3 }): GuardContext => ({
  sources: new Map([["S1", data]]),
  question: "What needs my attention?",
  today: "2026-12-08",
});

const verified = (text: string, sources = ["S1"]): Statement => ({
  text,
  label: "verified",
  sources,
});

describe("faithfulness guard: invented figures (review probes)", () => {
  it.each([
    ["There are twelve overdue checks."],
    ["8 fridges failed temperature checks."],
    ["14 staff are off sick; 30 jobs overdue."],
    ["You are 3 hours over budget."],
  ])("removes %s", (text) => {
    const g = guardStatements([verified(text)], ctx());
    expect(g.removedUntraced).toBe(1);
    expect(g.statements).toEqual([]);
  });
});

describe("faithfulness guard: traceable figures", () => {
  it("keeps a count the tool returned, and a date and time quoted exactly", () => {
    const g = guardStatements(
      [verified("3 open items."), verified("The first is due 08/12/2026 14:30.")],
      ctx(),
    );
    expect(g.removedUntraced).toBe(0);
    expect(g.statements.map((s) => s.label)).toEqual(["verified", "verified"]);
  });

  it("accepts a number written in words when it matches a value", () => {
    expect(guardStatements([verified("Three items are open.")], ctx()).removedUntraced).toBe(0);
    expect(
      guardStatements([verified("A dozen items are open.")], ctx({ open_items: 12 }))
        .removedUntraced,
    ).toBe(0);
  });

  it("does not treat 'no one' as a figure", () => {
    expect(guardStatements([verified("No one has signed off.")], ctx()).removedUntraced).toBe(0);
  });

  it("counts the items in a list as a figure", () => {
    const g = guardStatements(
      [verified("2 jobs are open.")],
      ctx({ jobs: [{ title: "Ice machine" }, { title: "Door" }] }),
    );
    expect(g.removedUntraced).toBe(0);
  });

  it("checks a unit against what the value measures", () => {
    const data = { planned_hours: 40, budget_hours: 36, planned_minus_budget_hours: 4 };
    expect(
      guardStatements(
        [verified("Planned hours are 4 hours over the budget of 36 hours.")],
        ctx(data),
      ).removedUntraced,
    ).toBe(0);
    expect(guardStatements([verified("36 covers are forecast.")], ctx(data)).removedUntraced).toBe(
      1,
    );
  });

  it("uses only the sources a statement cites", () => {
    const g = guardStatements([verified("5 jobs are open.", ["S1"])], {
      sources: new Map<string, unknown>([
        ["S1", { open_items: 3 }],
        ["S2", { open_jobs: 5 }],
      ]),
      question: "jobs?",
      today: "2026-12-08",
    });
    expect(g.removedUntraced).toBe(1);
  });

  it("allows figures from the question, and numbers inside quoted names", () => {
    const g = guardStatements([verified("Over the last 7 days, Fridge 2 had 3 readings.")], {
      sources: new Map([["S1", { name: "Fridge 2", readings: 3 }]]),
      question: "What happened over the last 7 days?",
      today: "2026-12-08",
    });
    expect(g.removedUntraced).toBe(0);
  });

  it("removes a figure in an uncited recommendation unless the question has it", () => {
    const rec = (text: string): Statement => ({ text, label: "recommendation", sources: [] });
    const g = guardStatements([rec("Fix the 4 broken fridges."), rec("Fix the fridges.")], ctx());
    expect(g.removedUntraced).toBe(1);
    expect(g.statements.map((s) => s.text)).toEqual(["Fix the fridges."]);
  });

  it("downgrades an uncited fact to unknown", () => {
    const g = guardStatements([verified("Things look fine.", [])], ctx());
    expect(g.downgraded).toBe(1);
    expect(g.statements[0].label).toBe("unknown");
  });
});

describe("figuresIn", () => {
  it("reads digits, thousands, decimals, money, percentages and number words", () => {
    expect(
      figuresIn("1,200 covers, £3.50, 12% and twenty-one, plus a dozen").map((f) => f.value),
    ).toEqual(["1200", "3.5", "12", "21", "12"]);
  });

  it("ignores ids and source references", () => {
    expect(figuresIn("job 0a0a0a0a-0000-4000-8000-000000000001 (S1)")).toEqual([]);
  });
});
