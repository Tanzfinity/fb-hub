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

// Second review (N2): the re-review's probe data and every phrasing it found kept.
const probe = {
  due: "08/12/2026 14:30",
  open_items: 3,
  total_open: 3,
  temp_c: 8,
  jobs: [{ title: "Ice machine" }],
};

describe("faithfulness guard: evasions from the re-review (N2)", () => {
  it.each([
    ["The delivery is due at 9am."],
    ["Waste cost 20p per cover."],
    ["Waste was 40kg today."],
    ["The walk-in is at 5C."],
    ["Overtime ran to 12hrs."],
    ["Spend is £5k over budget."],
    ["Sales were 1.2m."],
    ["Sales were £3m."],
    ["It is 3x the usual waste."],
    ["Up 3-fold."],
    ["Three thousand pounds were lost."],
    ["3 million in sales."],
    ["Spend is £3 over budget."],
    ["The fridge read -8°C."],
    ["The fridge read −8°C."],
    ["The fifth fridge failed."],
    ["Twelfth time this month."],
    ["The twentieth fridge failed."],
    ["A couple of fridges failed."],
    ["Several fridges failed."],
    ["Revenue doubled this week."],
    ["Fridge 2 failed twice."],
  ])("removes %s", (text) => {
    const g = guardStatements([verified(text)], ctx(probe));
    expect(g.removedUntraced).toBe(1);
    expect(g.statements).toEqual([]);
  });

  it.each([["Due at 9am."], ["Costs 20p each."], ["7 jobs are overdue."], ["A dozen fridges."]])(
    "removes %s when no tool data is cited, never showing it as unknown",
    (text) => {
      for (const s of [
        verified(text, []),
        { text, label: "unknown" as const, sources: [] },
        { text, label: "recommendation" as const, sources: [] },
      ]) {
        const g = guardStatements([s], ctx(probe));
        expect(g.removedUntraced).toBe(1);
        expect(g.statements).toEqual([]);
      }
    },
  );

  it("removes a figure with no tool data even when the question has it", () => {
    const g = guardStatements([{ text: "Over 7 days, check.", label: "unknown", sources: [] }], {
      ...ctx(probe),
      question: "What happened over the last 7 days?",
    });
    expect(g.removedUntraced).toBe(1);
  });

  it("keeps the sign: -8 is not 8, and 8 is not -8", () => {
    expect(
      guardStatements([verified("The fridge read -8°C.")], ctx({ temp_c: -8 })).removedUntraced,
    ).toBe(0);
    expect(
      guardStatements([verified("The fridge read 8°C.")], ctx({ temp_c: -8 })).removedUntraced,
    ).toBe(1);
  });

  it("matches money only against a money-valued field (pence)", () => {
    const data = { waste_cost_pence: 1250, open_items: 3 };
    expect(guardStatements([verified("Waste cost £12.50.")], ctx(data)).removedUntraced).toBe(0);
    expect(guardStatements([verified("Waste cost 1250p.")], ctx(data)).removedUntraced).toBe(0);
    expect(guardStatements([verified("Waste cost £3.")], ctx(data)).removedUntraced).toBe(1);
  });

  it("applies scale words and suffixes before matching", () => {
    const data = { sales_pence: 500000 };
    expect(guardStatements([verified("Sales were £5k.")], ctx(data)).removedUntraced).toBe(0);
    expect(
      guardStatements([verified("Sales were five thousand pounds.")], ctx(data)).removedUntraced,
    ).toBe(0);
    expect(guardStatements([verified("Sales were £5.")], ctx(data)).removedUntraced).toBe(1);
  });

  it("keeps ordinal words that match a value, and a leading 'First,'", () => {
    expect(
      guardStatements([verified("The third check is overdue.")], ctx(probe)).removedUntraced,
    ).toBe(0);
    expect(
      guardStatements(
        [{ text: "First, open the Action Centre.", label: "recommendation", sources: [] }],
        ctx(probe),
      ).removedUntraced,
    ).toBe(0);
  });

  it("keeps a unit-suffixed figure when the matching field holds it", () => {
    expect(
      guardStatements([verified("Overtime ran to 12hrs.")], ctx({ overtime_hours: 12 }))
        .removedUntraced,
    ).toBe(0);
    expect(
      guardStatements([verified("The walk-in is at 5C.")], ctx({ temp_c: 5 })).removedUntraced,
    ).toBe(0);
  });
});

// Third review (R2 and minors): the probe data again, with every phrasing it found kept.
describe("faithfulness guard: evasions from the third review (R2)", () => {
  it.each([
    // A letter or full stop directly before the digits.
    ["We served c.40 covers."],
    ["Waste is up x5."],
    ["Waste is up ×5."],
    ["approx.40 covers were served."],
    ["Around ~40 covers."],
    // Both sides of a fraction or ratio.
    ["8/10 checks passed."],
    ["3/10 checks failed."],
    ["Ratio of 3:2."], // 3 is a value, 2 is invented ("3:1" is traceable: the data has 3 and 1)
    // Ranges built from real values (3 and 8 are both in the data).
    ["3-8 items are open."],
    ["3–8 items are open."],
    ["Between 3 and 8 items are open."],
    // One-letter units the key merely contains (total_open has t, open_items has s).
    ["3t of waste."],
    ["3l of milk."],
    ["3s late."],
    // Proportions.
    ["Half the fridges failed."],
    ["A quarter of checks failed."],
    ["½ the fridges failed."],
    ["¾ of checks are done."],
  ])("removes %s", (text) => {
    const g = guardStatements([verified(text)], ctx(probe));
    expect(g.removedUntraced).toBe(1);
    expect(g.statements).toEqual([]);
  });

  it.each([["Waste is up x5."], ["½ the fridges failed."], ["c.40 covers."], ["8/10 passed."]])(
    "removes %s when no tool data is cited",
    (text) => {
      const g = guardStatements([{ text, label: "unknown", sources: [] }], ctx(probe));
      expect(g.removedUntraced).toBe(1);
      expect(g.statements).toEqual([]);
    },
  );

  it("keeps a fraction whose both sides are values, and a source reference", () => {
    const data = { passed: 8, total: 10 };
    expect(guardStatements([verified("8/10 checks passed.")], ctx(data)).removedUntraced).toBe(0);
    expect(guardStatements([verified("See S1: 8 passed.")], ctx(data)).removedUntraced).toBe(0);
  });

  it("treats an ordinal like any figure: kept when the value is in the data", () => {
    expect(guardStatements([verified("The 3rd check is late.")], ctx(probe)).removedUntraced).toBe(
      0,
    );
    expect(guardStatements([verified("The 4th check is late.")], ctx(probe)).removedUntraced).toBe(
      1,
    );
  });

  it("accepts a multi-letter glued unit only when a key token names it", () => {
    expect(
      guardStatements([verified("Waste was 40kg.")], ctx({ waste_kg: 40 })).removedUntraced,
    ).toBe(0);
    expect(
      guardStatements([verified("Waste was 40kg.")], ctx({ backlog: 40 })).removedUntraced,
    ).toBe(1);
  });

  it("matches a proportion only against a ratio-valued field", () => {
    expect(
      guardStatements([verified("Half the checks are done.")], ctx({ done_ratio: 0.5 }))
        .removedUntraced,
    ).toBe(0);
  });
});

describe("figuresIn", () => {
  it("reads numbers that run straight into letters or units, with scale and sign", () => {
    expect(figuresIn("9am, 20p, 40kg, £5k, 1.2m, 3x, -8°C").map((f) => f.value)).toEqual([
      "9",
      "20",
      "40",
      "5000",
      "1200000",
      "3",
      "-8",
    ]);
  });

  it("reads digits, thousands, decimals, money, percentages and number words", () => {
    expect(
      figuresIn("1,200 covers, £3.50, 12% and twenty-one, plus a dozen").map((f) => f.value),
    ).toEqual(["1200", "3.5", "12", "21", "12"]);
  });

  it("ignores ids and source references", () => {
    expect(figuresIn("job 0a0a0a0a-0000-4000-8000-000000000001 (S1)")).toEqual([]);
  });
});
