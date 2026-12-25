import { describe, expect, it } from "vitest";
import "@/test/page-mocks";
import { drawn } from "@/test/drawn";
import { LeaveCheckLines } from "./leave-check-lines";

const lines = async (elsewhere: number) =>
  drawn(
    await LeaveCheckLines({
      id: "a",
      check: { shifts: [], elsewhere, allowance: null, allowanceFailed: false },
    }),
  );

describe("before approving leave", () => {
  it("gives the number of shifts in departments the manager cannot see", async () => {
    expect(await lines(1)).toContain(
      "They also have 1 shift in another department. Tell that manager.",
    );
    expect(await lines(2)).toContain(
      "They also have 2 shifts in another department. Tell that manager.",
    );
    expect(await lines(0)).toBe("");
  });
});
