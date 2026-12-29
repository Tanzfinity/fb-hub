import { describe, expect, it, vi } from "vitest";
import { CountSaver, type SendCount } from "./count-saver";

/** A server whose answers the test gives, one at a time. */
function slowServer() {
  const calls: { itemId: string; quantity: number; answer: (ok: boolean) => void }[] = [];
  const send: SendCount = (c) =>
    new Promise((resolve) => calls.push({ ...c, answer: (ok) => resolve({ ok }) }));
  return { calls, send };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("CountSaver", () => {
  it("Submit straight after the last count waits for that count, then may go", async () => {
    const { calls, send } = slowServer();
    const s = new CountSaver(["gin", "rum"], { gin: 4 }, send);
    s.type("rum", "7");
    void s.save("rum"); // leaving the box, which pressing the button does
    let ready: boolean | undefined;
    const flushed = s.flush().then((ok) => (ready = ok));
    await tick();
    expect(ready).toBeUndefined();
    expect(calls).toHaveLength(1);
    calls[0].answer(true);
    await flushed;
    expect(ready).toBe(true);
    expect(calls).toHaveLength(1);
    expect(s.rows().rum).toEqual({ value: "7", saved: 7, status: "saved" });
  });

  it("saves a count whose box was never left", async () => {
    const send = vi.fn(async () => ({ ok: true }));
    const s = new CountSaver(["gin"], {}, send);
    s.type("gin", "2.5");
    expect(await s.flush()).toBe(true);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ itemId: "gin", quantity: 2.5 }));
  });

  it("counts what is typed before it is saved, so the button never says 0", () => {
    const s = new CountSaver(["gin", "rum", "ale"], { gin: 4 }, vi.fn());
    s.type("rum", "7");
    s.type("ale", "seven");
    expect(s.counted()).toBe(2);
  });

  it("is not ready while the network is down, and keeps what was typed", async () => {
    let up = false;
    const send = vi.fn(async () => {
      if (!up) throw new TypeError("Failed to fetch");
      return { ok: true };
    });
    const s = new CountSaver(["gin"], {}, send);
    s.type("gin", "9");
    await s.save("gin");
    expect(send).toHaveBeenCalledTimes(2);
    expect(s.rows().gin).toEqual({ value: "9", saved: null, status: "failed" });
    expect(await s.flush()).toBe(false);
    expect(s.rows().gin.value).toBe("9");
    up = true;
    expect(await s.flush()).toBe(true);
    expect(s.rows().gin.status).toBe("saved");
  });

  it("is not ready with a count that cannot be read", async () => {
    const send = vi.fn(async () => ({ ok: true }));
    const s = new CountSaver(["gin"], {}, send);
    s.type("gin", "-1");
    expect(await s.flush()).toBe(false);
    expect(s.rows().gin.status).toBe("invalid");
    expect(send).not.toHaveBeenCalled();
  });

  it("sends an item's counts one after the other, so the last one typed is the one kept", async () => {
    const { calls, send } = slowServer();
    const s = new CountSaver(["gin"], {}, send);
    s.type("gin", "1");
    void s.save("gin");
    await tick();
    s.type("gin", "12");
    const flushed = s.flush();
    await tick();
    expect(calls.map((c) => c.quantity)).toEqual([1]);
    calls[0].answer(true);
    await tick();
    expect(calls.map((c) => c.quantity)).toEqual([1, 12]);
    calls[1].answer(true);
    expect(await flushed).toBe(true);
    expect(s.rows().gin).toEqual({ value: "12", saved: 12, status: "saved" });
  });

  it("does not send a saved count again, and an emptied box goes back to the saved count", async () => {
    const send = vi.fn(async () => ({ ok: true }));
    const s = new CountSaver(["gin"], { gin: 4 }, send);
    expect(await s.flush()).toBe(true);
    s.type("gin", " ");
    expect(await s.flush()).toBe(true);
    expect(s.rows().gin).toEqual({ value: "4", saved: 4, status: "saved" });
    expect(send).not.toHaveBeenCalled();
  });

  it("stops at a refusal and passes on its reason", async () => {
    const refused = vi.fn();
    const send = vi.fn(async () => ({ ok: false, message: "This stocktake is closed." }));
    const s = new CountSaver(["gin"], {}, send, refused);
    s.type("gin", "3");
    expect(await s.flush()).toBe(false);
    expect(send).toHaveBeenCalledTimes(1);
    expect(refused).toHaveBeenCalledWith("This stocktake is closed.");
  });
});
