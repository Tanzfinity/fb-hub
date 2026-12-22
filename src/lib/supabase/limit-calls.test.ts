import { describe, expect, it } from "vitest";
import { limitCalls } from "./limit-calls";

/** A fetch whose answers are given by hand, so the order can be checked. */
function manual() {
  const started: string[] = [];
  const open = new Map<string, { ok: () => void; fail: () => void }>();
  const call = ((url: string) => {
    started.push(url);
    return new Promise<Response>((resolve, reject) =>
      open.set(url, { ok: () => resolve(new Response(url)), fail: () => reject(new Error(url)) }),
    );
  }) as unknown as typeof fetch;
  return { call, started, open };
}
const settle = () => new Promise((r) => setTimeout(r, 0));

describe("limitCalls (22/12/2026)", () => {
  it("runs no more than the limit at once and starts the rest in order", async () => {
    const { call, started, open } = manual();
    const limited = limitCalls(2, call);
    const all = ["a", "b", "c", "d"].map((u) => limited(u));
    await settle();
    expect(started).toEqual(["a", "b"]);
    open.get("b")!.ok();
    await settle();
    expect(started).toEqual(["a", "b", "c"]);
    open.get("a")!.ok();
    open.get("c")!.ok();
    await settle();
    expect(started).toEqual(["a", "b", "c", "d"]);
    open.get("d")!.ok();
    expect(await Promise.all((await Promise.all(all)).map((r) => r.text()))).toEqual([
      "a",
      "b",
      "c",
      "d",
    ]);
  });

  it("gives the place back when a call fails, and passes the failure on", async () => {
    const { call, started, open } = manual();
    const limited = limitCalls(1, call);
    const first = limited("a");
    const second = limited("b");
    await settle();
    open.get("a")!.fail();
    await expect(first).rejects.toThrow("a");
    await settle();
    expect(started).toEqual(["a", "b"]);
    open.get("b")!.ok();
    expect((await second).ok).toBe(true);
    // The place is free again afterwards.
    void limited("c");
    await settle();
    expect(started).toEqual(["a", "b", "c"]);
  });
});
