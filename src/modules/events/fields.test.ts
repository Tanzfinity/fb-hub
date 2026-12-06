import { describe, expect, it } from "vitest";
import { changedAnswers, fieldsToShow, postedAnswers, type EventField } from "./fields";

const f = (id: string, position: number, archived = false): EventField => ({
  id,
  name: `Field ${id}`,
  position,
  archived_at: archived ? "2026-12-01T00:00:00Z" : null,
});

describe("changedAnswers", () => {
  it("returns nothing when unchanged", () => {
    expect(changedAnswers({ a: "x" }, { a: "x" })).toEqual([]);
  });
  it("returns the new value when edited", () => {
    expect(changedAnswers({ a: "x" }, { a: "y" })).toEqual([{ field_id: "a", value: "y" }]);
  });
  it("returns null when cleared", () => {
    expect(changedAnswers({ a: "x" }, { a: "" })).toEqual([{ field_id: "a", value: null }]);
    expect(changedAnswers({ a: "x" }, { a: "   " })).toEqual([{ field_id: "a", value: null }]);
  });
  it("ignores surrounding whitespace", () => {
    expect(changedAnswers({ a: "x" }, { a: " x " })).toEqual([]);
  });
  it("returns a new key's value", () => {
    expect(changedAnswers({}, { b: " hello " })).toEqual([{ field_id: "b", value: "hello" }]);
  });
  it("leaves out a new empty key", () => {
    expect(changedAnswers({}, { b: "" })).toEqual([]);
  });
});

describe("fieldsToShow", () => {
  it("keeps position order", () => {
    const r = fieldsToShow([f("b", 2), f("a", 1), f("c", 3)], {});
    expect(r.map((x) => x.id)).toEqual(["a", "b", "c"]);
  });
  it("hides an archived field with no answer", () => {
    expect(fieldsToShow([f("a", 1), f("b", 2, true)], {}).map((x) => x.id)).toEqual(["a"]);
    expect(fieldsToShow([f("a", 1), f("b", 2, true)], { b: "  " }).map((x) => x.id)).toEqual(["a"]);
  });
  it("shows an archived field with an answer, marked retired, after active ones", () => {
    const r = fieldsToShow([f("a", 1, true), f("b", 2)], { a: "yes" });
    expect(r.map((x) => [x.id, x.retired])).toEqual([
      ["b", false],
      ["a", true],
    ]);
  });
});

describe("postedAnswers", () => {
  const form = (entries: Record<string, string>) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(entries)) fd.set(k, v);
    return fd;
  };

  it("is null when the form had no extra details (nothing to save)", () => {
    expect(postedAnswers(form({ eventId: "e" }))).toBeNull();
  });

  it("parses the answers and the originals when posted", () => {
    expect(postedAnswers(form({ answers: '{"a":"x"}', answersInitial: '{"a":""}' }))).toEqual({
      answers: { a: "x" },
      answersInitial: { a: "" },
    });
  });

  it("treats missing originals as empty", () => {
    expect(postedAnswers(form({ answers: '{"a":"x"}' }))).toEqual({
      answers: { a: "x" },
      answersInitial: {},
    });
  });

  it("passes unreadable JSON through as null so validation rejects it", () => {
    expect(postedAnswers(form({ answers: "{oops" }))).toEqual({
      answers: null,
      answersInitial: {},
    });
  });
});
