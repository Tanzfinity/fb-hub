import { describe, expect, it } from "vitest";
import { loaded } from "./loaded";

describe("loaded", () => {
  it("gives the answer of a read that worked, also when there is nothing", async () => {
    expect(await loaded(Promise.resolve({ data: [1], error: null }))).toEqual({
      data: [1],
      error: null,
    });
    expect((await loaded(Promise.resolve({ data: null, error: null }))).data).toBeNull();
    expect((await loaded(Promise.resolve({ count: 0 }))).count).toBe(0);
  });
  it("throws for a read that failed, with the code and nothing of the message", async () => {
    const failed = Promise.resolve({
      data: null,
      error: { code: "57014", message: "statement about Priya" },
    });
    await expect(loaded(failed)).rejects.toThrow("This could not be loaded (57014)");
    // No connection at all: no code.
    await expect(loaded(Promise.resolve({ data: null, error: { code: "" } }))).rejects.toThrow(
      "(unknown)",
    );
  });
  it("takes an address with a word for an id as one that does not exist", async () => {
    const result = await loaded(Promise.resolve({ data: null, error: { code: "22P02" } }));
    expect(result.data).toBeNull();
  });
});
