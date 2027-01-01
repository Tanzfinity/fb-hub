import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { createOutbox } from "./outbox";
import { foodSafetyOutbox, type FoodSafetyEntry } from "@/modules/food-safety/outbox";

class MemoryStorage {
  private data = new Map<string, string>();
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
  keys() {
    return [...this.data.keys()];
  }
}

let storage: MemoryStorage;
const reading = (clientId: string, recordedAt = "2026-12-01T09:00:00.000Z"): FoodSafetyEntry => ({
  kind: "temperature",
  clientId,
  orgSlug: "the-red-lion",
  equipmentId: "00000000-0000-4000-8000-000000000001",
  equipmentName: "Walk-in fridge",
  reading: "3.5",
  actionTaken: "",
  recordedAt,
});

describe("device outbox", () => {
  beforeEach(() => {
    storage = new MemoryStorage();
    (globalThis as unknown as { localStorage: MemoryStorage }).localStorage = storage;
  });

  it("keeps separate lists per purpose", () => {
    const other = createOutbox<{ clientId: string }>("fbhub.other.v1.");
    foodSafetyOutbox.add("u1", reading("a"));
    other.add("u1", { clientId: "b" });
    expect(foodSafetyOutbox.read("u1")).toHaveLength(1);
    expect(other.read("u1")).toEqual([{ clientId: "b" }]);
  });

  it("a record of a business the person is not in any more doesn't block the ones behind it", async () => {
    foodSafetyOutbox.add("u1", reading("a"));
    foodSafetyOutbox.add("u1", reading("b"));
    const result = await foodSafetyOutbox.flush("u1", async (e) => {
      if (e.clientId === "a")
        throw Object.assign(new Error("x"), { digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
      return { ok: true };
    });
    expect(result).toMatchObject({ sent: 1, remaining: 0 });
    expect(result.rejected.map((r) => r.entry.clientId)).toEqual(["a"]);
  });

  it("nothing leaves the device while somebody else is signed in", async () => {
    foodSafetyOutbox.add("u1", reading("a"));
    foodSafetyOutbox.add("u1", reading("b"));
    const result = await foodSafetyOutbox.flush("u1", async () => {
      throw new Error("OTHER_PERSON");
    });
    expect(result).toEqual({ sent: 0, rejected: [], remaining: 2 });
  });

  it("a photo that was uploaded goes with the record", async () => {
    foodSafetyOutbox.add("u1", { ...reading("a"), photoPath: "o/u/p.jpg" });
    const seen: unknown[] = [];
    await foodSafetyOutbox.flush("u1", async (e) => {
      seen.push(e.photoPath);
      return { ok: true };
    });
    expect(seen).toEqual(["o/u/p.jpg"]);
    // The forms may not take it off on the way to the device.
    for (const form of ["temperature-form", "cleaning-signoff"])
      expect(readFileSync(`src/modules/food-safety/components/${form}.tsx`, "utf8")).not.toMatch(
        /photoPath: null/,
      );
  });

  it("keeps the device time of each record for the replay", async () => {
    foodSafetyOutbox.add("u1", reading("a", "2026-12-01T22:59:00.000Z"));
    const seen: string[] = [];
    await foodSafetyOutbox.flush("u1", async (e) => {
      if (e.kind === "temperature") seen.push(e.recordedAt);
      return { ok: true };
    });
    expect(seen).toEqual(["2026-12-01T22:59:00.000Z"]);
  });

  it("sends in order, drops refused records and reports them", async () => {
    foodSafetyOutbox.add("u1", reading("a"));
    foodSafetyOutbox.add("u1", reading("b"));
    foodSafetyOutbox.add("u1", reading("c"));
    const order: string[] = [];
    const result = await foodSafetyOutbox.flush("u1", async (e) => {
      order.push(e.clientId);
      return e.clientId === "b"
        ? { ok: false, error: "That equipment is not in use." }
        : { ok: true };
    });
    expect(order).toEqual(["a", "b", "c"]);
    expect(result.sent).toBe(2);
    expect(result.rejected.map((r) => r.error)).toEqual(["That equipment is not in use."]);
    expect(result.remaining).toBe(0);
    expect(storage.keys()).toEqual([]);
  });

  it("stops at a network failure and keeps the rest", async () => {
    foodSafetyOutbox.add("u1", reading("a"));
    foodSafetyOutbox.add("u1", reading("b"));
    const result = await foodSafetyOutbox.flush("u1", async (e) => {
      if (e.clientId === "b") throw new TypeError("Failed to fetch");
      return { ok: true };
    });
    expect(result).toMatchObject({ sent: 1, remaining: 1 });
    expect(foodSafetyOutbox.read("u1").map((e) => e.clientId)).toEqual(["b"]);
  });

  it("keeps records when the server fails for a passing reason (retry)", async () => {
    foodSafetyOutbox.add("u1", reading("a"));
    foodSafetyOutbox.add("u1", reading("b"));
    const result = await foodSafetyOutbox.flush("u1", async () => ({
      ok: false,
      retry: true,
      error: "Something went wrong",
    }));
    expect(result).toMatchObject({ sent: 0, rejected: [], remaining: 2 });
    expect(foodSafetyOutbox.read("u1").map((e) => e.clientId)).toEqual(["a", "b"]);
  });

  it("only sends once when two flushes overlap", async () => {
    foodSafetyOutbox.add("u1", reading("a"));
    let calls = 0;
    const send = async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 5));
      return { ok: true };
    };
    const [one, two] = await Promise.all([
      foodSafetyOutbox.flush("u1", send),
      foodSafetyOutbox.flush("u1", send),
    ]);
    expect(calls).toBe(1);
    expect(one.sent + two.sent).toBe(1);
  });

  it("keeps a refused record on the device until the person acts, where that was asked", async () => {
    const counts = createOutbox<{ clientId: string; pence: number }>("fbhub.kept.v1.", {
      keepRefused: true,
    });
    counts.add("u1", { clientId: "a", pence: 105150 });
    counts.add("u1", { clientId: "b", pence: 5 });
    const sent: string[] = [];
    const send = async (e: { clientId: string }) => {
      sent.push(e.clientId);
      return e.clientId === "a" ? { ok: false, error: "That day is closed." } : { ok: true };
    };
    expect(await counts.flush("u1", send)).toMatchObject({ sent: 1, remaining: 0 });
    expect(counts.read("u1")).toEqual([
      { clientId: "a", pence: 105150, refused: "That day is closed." },
    ]);
    // It is not sent again by itself: only when the person says so.
    await counts.flush("u1", send);
    expect(sent).toEqual(["a", "b"]);
    counts.retry("u1", "a");
    await counts.flush("u1", send);
    expect(sent).toEqual(["a", "b", "a"]);
    counts.remove("u1", "a");
    expect(counts.read("u1")).toEqual([]);
  });

  it("survives unreadable storage", () => {
    storage.setItem("fbhub.fs-outbox.v1.u1", "{not json");
    expect(foodSafetyOutbox.read("u1")).toEqual([]);
  });
});
