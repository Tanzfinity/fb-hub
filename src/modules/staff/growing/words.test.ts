import { describe, expect, it } from "vitest";
import type { Goal, Meeting } from "./types";
import { figuresFromForm, ownGoals, positionFromForm, sortTalks } from "./words";

const goal = (g: Partial<Goal>): Goal => ({
  id: "g",
  level: "person",
  title: "A goal",
  due_on: null,
  state: "on_the_way",
  plan_id: null,
  helps: null,
  can_change: true,
  ...g,
});
const meeting = (m: Partial<Meeting>): Meeting => ({
  id: "m",
  kind: "one_to_one",
  planned_at: null,
  held_on: null,
  help: null,
  ends_on: null,
  cancelled: false,
  shared: false,
  by_name: "Kim",
  at: "2027-01-01",
  mine: false,
  notes: [],
  ...m,
});

describe("ownGoals", () => {
  it("counts the person's open goals, never a team's or an improvement plan's", () => {
    const r = ownGoals({
      goals: [
        goal({ id: "1", state: "needs_help" }),
        goal({ id: "2", state: "done" }),
        goal({ id: "3", state: "needs_help", plan_id: "p" }),
        goal({ id: "4", level: "team", state: "needs_help" }),
      ],
    });
    expect(r.open.map((g) => g.id)).toEqual(["1"]);
    expect(r.closed.map((g) => g.id)).toEqual(["2"]);
    expect(r.shared.map((g) => g.id)).toEqual(["4"]);
    expect(r.needHelp).toBe(1);
  });
});

describe("sortTalks", () => {
  const note = { id: 1, body: "x", mine: false, from_person: true, by_name: "Sam", at: "" };
  const r = sortTalks([
    meeting({ id: "later", planned_at: "2027-02-01T10:00:00Z" }),
    meeting({ id: "sooner", planned_at: "2027-01-10T10:00:00Z" }),
    meeting({ id: "held", held_on: "2026-12-01" }),
    meeting({ id: "gone", planned_at: "2027-01-05T10:00:00Z", cancelled: true }),
    meeting({
      id: "goneWithWords",
      planned_at: "2027-01-06T10:00:00Z",
      cancelled: true,
      notes: [note],
    }),
    meeting({ id: "plan", kind: "improvement", held_on: "2026-12-01" }),
  ]);
  it("puts the soonest planned talk next", () => expect(r.next?.id).toBe("sooner"));
  it("keeps an improvement plan apart from the talks", () => {
    expect(r.plans.map((m) => m.id)).toEqual(["plan"]);
    expect(r.held.map((m) => m.id)).toEqual(["held", "goneWithWords"]);
  });
});

describe("forms", () => {
  it("leaves out skills without a level", () => {
    const fd = new FormData();
    fd.set("skill_a", "competent");
    fd.set("skill_b", "");
    fd.append("next", "p1");
    fd.append("next", "p2");
    expect(positionFromForm(fd)).toEqual({ skills: { a: "competent" }, next: ["p1", "p2"] });
  });
  it("gathers the figures of each position", () => {
    const fd = new FormData();
    fd.append("figures_x", "checks_on_time");
    fd.append("figures_x", "procedures_read");
    expect(figuresFromForm(fd)).toEqual({ x: ["checks_on_time", "procedures_read"] });
  });
});
