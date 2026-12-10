import { describe, expect, it } from "vitest";
import { positionChanges } from "./positions";

const A1 = "11111111-1111-4111-8111-111111111111";
const A2 = "22222222-2222-4222-8222-222222222222";
const WAITER = "33333333-3333-4333-8333-333333333333";
const WAITRESS = "44444444-4444-4444-8444-444444444444";
const OLD = "55555555-5555-4555-8555-555555555555";

const assignments = [
  { id: A1, job_position_id: null },
  { id: A2, job_position_id: OLD },
];
const positions = [
  { id: WAITER, archived_at: null },
  { id: WAITRESS, archived_at: null },
  { id: OLD, archived_at: "2026-12-01T00:00:00Z" },
];

describe("positionChanges", () => {
  it("returns only the assignments whose position changes", () => {
    const entries: [string, string][] = [
      [`position_${A1}`, WAITER],
      [`position_${A2}`, OLD],
    ];
    expect(positionChanges(entries, assignments, positions)).toEqual([
      { assignmentId: A1, positionId: WAITER },
    ]);
  });

  it("clears a position with an empty value", () => {
    expect(positionChanges([[`position_${A2}`, ""]], assignments, positions)).toEqual([
      { assignmentId: A2, positionId: null },
    ]);
  });

  it("ignores other form fields", () => {
    expect(positionChanges([["orgSlug", "x"]], assignments, positions)).toEqual([]);
  });

  it("refuses an assignment that is not this person's", () => {
    const other = "66666666-6666-4666-8666-666666666666";
    expect(positionChanges([[`position_${other}`, WAITER]], assignments, positions)).toBeNull();
  });

  it("refuses a position that is not in the business's list", () => {
    const other = "77777777-7777-4777-8777-777777777777";
    expect(positionChanges([[`position_${A1}`, other]], assignments, positions)).toBeNull();
  });

  it("refuses giving out an archived position, but keeps it where it is already held", () => {
    expect(positionChanges([[`position_${A1}`, OLD]], assignments, positions)).toBeNull();
    expect(positionChanges([[`position_${A2}`, OLD]], assignments, positions)).toEqual([]);
  });

  it("refuses a value that is not an id", () => {
    expect(positionChanges([[`position_${A1}`, "Server"]], assignments, positions)).toBeNull();
  });
});
