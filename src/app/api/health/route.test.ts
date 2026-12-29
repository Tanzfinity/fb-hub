import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { databaseAnswers, forgetHealth } from "./check";
import { GET } from "./route";

const fetched = vi.fn();
beforeEach(() => {
  forgetHealth();
  fetched.mockReset().mockImplementation(async () => Response.json(true));
  vi.stubGlobal("fetch", fetched);
});
afterEach(() => vi.unstubAllGlobals());

describe("/api/health", () => {
  it("says ok", async () => {
    const res = await GET();
    expect([res.status, await res.text()]).toEqual([200, "ok"]);
  });

  it.each([
    ["an error", async () => Response.json({ message: "secret detail" }, { status: 500 })],
    ["no answer", () => Promise.reject(new Error("db.example refused"))],
  ])("says only not ok after %s", async (_, answer) => {
    fetched.mockImplementation(answer);
    const res = await GET();
    expect([res.status, await res.text()]).toEqual([503, "not ok"]);
  });

  it("asks the database once in 30 seconds, however many ask", async () => {
    await Promise.all(Array.from({ length: 200 }, () => databaseAnswers(1000)));
    await databaseAnswers(30_999);
    expect(fetched).toHaveBeenCalledTimes(1);
    await databaseAnswers(31_000);
    expect(fetched).toHaveBeenCalledTimes(2);
  });
});
