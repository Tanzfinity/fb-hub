import { describe, expect, it } from "vitest";
import { briefingCard, toDoCard } from "./phone-today-shape";
import type { ToDoItem } from "./summaries";

const item = (kind: "checklist" | "task", n: number) => ({ key: `${kind}${n}`, kind }) as ToDoItem;
const both = { checklists: true, tasks: true };

describe("the to-do card", () => {
  it("counts each kind and opens Checklists, or Tasks when only tasks are due", () => {
    const three = [item("checklist", 1), item("task", 1), item("checklist", 2)];
    expect(toDoCard(three, both, "/b")).toEqual({
      total: 3,
      checklists: 2,
      tasks: 1,
      href: "/b/checklists",
    });
    expect(toDoCard([item("task", 1)], both, "/b").href).toBe("/b/tasks");
    expect(toDoCard([], both, "/b").href).toBe("/b/checklists");
  });
  it("never names a part the business does not have", () => {
    const onlyTasks = toDoCard([], { checklists: false, tasks: true }, "/b");
    expect(onlyTasks).toMatchObject({ checklists: null, tasks: 0, href: "/b/tasks" });
    const onlyChecks = toDoCard([], { checklists: true, tasks: false }, "/b");
    expect(onlyChecks).toMatchObject({ checklists: 0, tasks: null, href: "/b/checklists" });
  });
});

describe("the briefing card", () => {
  const a = { id: "a", title: "A", requires_ack: true };
  const b = { id: "b", title: "B", requires_ack: true };
  const c = { id: "c", title: "C", requires_ack: false };
  it("opens the only one, or the only one left to confirm, where its button is", () => {
    expect(briefingCard([a], new Map(), "/b").href).toBe("/b/briefings/a");
    expect(briefingCard([b, a, c], new Map([["a", 1]]), "/b")).toEqual({
      title: "B",
      more: 2,
      toConfirm: 1,
      href: "/b/briefings/b",
    });
  });
  it("opens the list for several, and when there is none", () => {
    expect(briefingCard([a, b], new Map(), "/b")).toMatchObject({
      toConfirm: 2,
      href: "/b/briefings",
    });
    expect(briefingCard([], new Map(), "/b")).toEqual({
      title: null,
      more: 0,
      toConfirm: 0,
      href: "/b/briefings",
    });
  });
});
