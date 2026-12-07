import { describe, expect, it } from "vitest";
import { logRowTone } from "./log-row";

describe("logRowTone", () => {
  it("tints each log row by its outcome; the outcome word is always shown beside it", () => {
    expect(logRowTone("answered")).toBe("accent");
    expect(logRowTone("no_source")).toBe("warning");
    expect(logRowTone("safety")).toBe("warning");
    expect(logRowTone("error")).toBe("danger");
    expect(logRowTone("pending")).toBe("neutral");
    expect(logRowTone("declined")).toBe("neutral");
  });
});
