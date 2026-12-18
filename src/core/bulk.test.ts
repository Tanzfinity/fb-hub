import { describe, expect, it } from "vitest";
import { BULK_MAX, groupReasons, runEach } from "./bulk";

describe("runEach", () => {
  it("runs every id once, in order, and counts the successes", async () => {
    const seen: string[] = [];
    const out = await runEach(
      ["a", "b", "a", "c"],
      async (id) => {
        seen.push(id);
      },
      () => "x",
    );
    expect(seen).toEqual(["a", "b", "c"]);
    expect(out).toEqual({ done: 3, failed: [] });
  });

  it("keeps going after a failure and records each reason", async () => {
    const out = await runEach(
      ["a", "b", "c"],
      async (id) => {
        if (id === "b") throw new Error("Already decided");
      },
      (e) => (e instanceof Error ? e.message : "?"),
    );
    expect(out).toEqual({ done: 2, failed: [{ id: "b", reason: "Already decided" }] });
  });

  it("refuses more than the limit", async () => {
    const ids = Array.from({ length: BULK_MAX + 1 }, (_, i) => String(i));
    await expect(
      runEach(
        ids,
        async () => {},
        () => "x",
      ),
    ).rejects.toThrow();
    expect(BULK_MAX).toBe(100);
  });
});

describe("groupReasons", () => {
  it("counts each reason once, most common first", () => {
    expect(
      groupReasons([
        { id: "1", reason: "B" },
        { id: "2", reason: "A" },
        { id: "3", reason: "A" },
      ]),
    ).toEqual([
      { reason: "A", count: 2 },
      { reason: "B", count: 1 },
    ]);
  });
});
