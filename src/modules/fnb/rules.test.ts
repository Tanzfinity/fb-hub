import { describe, expect, it } from "vitest";
import {
  activeEightySix,
  eightySixInput,
  memberName,
  prepItemInput,
  prepProgress,
  prepTaskInput,
  refusalInput,
  refusalNoteInput,
  taskStatusInput,
} from "./rules";

const LOC = "6f1c2b8e-3a4d-4e5f-9a0b-1c2d3e4f5a6b";

describe("prepProgress", () => {
  it("counts done tasks against the tasks still needed", () => {
    expect(
      prepProgress([
        { status: "done" },
        { status: "to_do" },
        { status: "doing" },
        { status: "not_needed" },
      ]),
    ).toEqual({ total: 4, done: 1, open: 2, percent: 33 });
  });
  it("is complete when every needed task is done or nothing is needed", () => {
    expect(prepProgress([{ status: "done" }, { status: "not_needed" }]).percent).toBe(100);
    expect(prepProgress([])).toEqual({ total: 0, done: 0, open: 0, percent: 0 });
  });
});

describe("activeEightySix", () => {
  const now = new Date("2026-12-11T20:00:00Z");
  it("keeps entries not brought back and not expired, newest first", () => {
    const rows = [
      {
        id: "a",
        back_at: null,
        expires_at: "2026-12-12T04:00:00Z",
        marked_at: "2026-12-11T18:00:00Z",
      },
      {
        id: "b",
        back_at: "2026-12-11T19:00:00Z",
        expires_at: "2026-12-12T04:00:00Z",
        marked_at: "2026-12-11T17:00:00Z",
      },
      {
        id: "c",
        back_at: null,
        expires_at: "2026-12-11T04:00:00Z",
        marked_at: "2026-12-10T22:00:00Z",
      },
      {
        id: "d",
        back_at: null,
        expires_at: "2026-12-12T04:00:00Z",
        marked_at: "2026-12-11T19:30:00Z",
      },
    ];
    expect(activeEightySix(rows, now).map((r) => r.id)).toEqual(["d", "a"]);
  });
});

describe("prepItemInput", () => {
  it("accepts a library item and turns blanks into nulls", () => {
    const r = prepItemInput.safeParse({
      locationId: LOC,
      name: " Pastry cream ",
      section: "",
      unit: "litre",
      par: "2.5",
      departmentId: "",
      sort: "",
    });
    expect(r.success && r.data).toMatchObject({
      name: "Pastry cream",
      section: null,
      par: 2.5,
      departmentId: null,
      sort: 0,
    });
  });
  it("refuses one-letter names, unknown units and negative par", () => {
    const base = { locationId: LOC, name: "Soup", unit: "litre", par: "1" };
    expect(prepItemInput.safeParse({ ...base, name: "X" }).success).toBe(false);
    expect(prepItemInput.safeParse({ ...base, unit: "bucket" }).success).toBe(false);
    expect(prepItemInput.safeParse({ ...base, par: "-1" }).success).toBe(false);
  });
});

describe("prepTaskInput and taskStatusInput", () => {
  it("needs a list for a new line and limits notes to 300 characters", () => {
    expect(prepTaskInput.safeParse({ name: "Garnish", unit: "each" }).success).toBe(false);
    expect(prepTaskInput.safeParse({ listId: LOC, name: "Garnish", unit: "each" }).success).toBe(
      true,
    );
    expect(taskStatusInput.safeParse({ taskId: LOC, status: "done" }).success).toBe(true);
    expect(taskStatusInput.safeParse({ taskId: LOC, status: "finished" }).success).toBe(false);
    expect(
      taskStatusInput.safeParse({ taskId: LOC, status: "done", note: "x".repeat(301) }).success,
    ).toBe(false);
  });
});

describe("eightySixInput", () => {
  it("needs a name, area and reason", () => {
    expect(
      eightySixInput.safeParse({
        locationId: LOC,
        name: "Fish pie",
        area: "kitchen",
        reason: "ran_out",
      }).success,
    ).toBe(true);
    expect(
      eightySixInput.safeParse({
        locationId: LOC,
        name: "Fish pie",
        area: "terrace",
        reason: "ran_out",
      }).success,
    ).toBe(false);
    expect(
      eightySixInput.safeParse({ locationId: LOC, name: "Fish pie", area: "bar", reason: "bored" })
        .success,
    ).toBe(false);
  });
});

describe("refusalInput", () => {
  const now = new Date("2026-12-11T21:00:00Z");
  const base = {
    locationId: LOC,
    occurredAt: "2026-12-11T20:45",
    area: "bar",
    product: "alcohol",
    reason: "no_id",
  };
  it("converts the London time to UTC and keeps an optional description", () => {
    const r = refusalInput(now).safeParse({ ...base, description: " Group of four " });
    expect(r.success && r.data).toMatchObject({
      occurredAt: "2026-12-11T20:45:00.000Z",
      description: "Group of four",
      idType: null,
      witnessId: null,
    });
  });
  it("refuses future times, times over 7 days ago and descriptions over 200 characters", () => {
    expect(refusalInput(now).safeParse({ ...base, occurredAt: "2026-12-11T22:00" }).success).toBe(
      false,
    );
    expect(refusalInput(now).safeParse({ ...base, occurredAt: "2026-12-03T20:00" }).success).toBe(
      false,
    );
    expect(refusalInput(now).safeParse({ ...base, description: "x".repeat(201) }).success).toBe(
      false,
    );
    expect(refusalInput(now).safeParse({ ...base, reason: "looked_shifty" }).success).toBe(false);
  });
});

describe("refusalNoteInput", () => {
  it("needs 1 to 500 characters", () => {
    expect(refusalNoteInput.safeParse({ refusalId: LOC, body: "  " }).success).toBe(false);
    expect(refusalNoteInput.safeParse({ refusalId: LOC, body: "Spoke to the team" }).success).toBe(
      true,
    );
    expect(refusalNoteInput.safeParse({ refusalId: LOC, body: "x".repeat(501) }).success).toBe(
      false,
    );
  });
});

describe("memberName", () => {
  const team = [
    { membershipId: "m-1", userId: "u-1", name: "Sam" },
    { membershipId: "m-2", userId: "u-2", name: "Priya" },
  ];
  it("finds the person by membership id, not user id", () => {
    expect(memberName(team, "m-2")).toBe("Priya");
    expect(memberName(team, "u-2")).toBe("");
  });
  it("returns an empty string when nobody is set or found", () => {
    expect(memberName(team, null)).toBe("");
    expect(memberName(team, "m-9")).toBe("");
  });
});
