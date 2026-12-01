import { beforeEach, describe, expect, it } from "vitest";
import { addToOutbox, flushOutbox, readOutbox, type OutboxEntry } from "./outbox";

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
}

const entry = (clientId: string): OutboxEntry => ({
  orgSlug: "the-red-lion",
  runId: "00000000-0000-4000-8000-000000000001",
  itemId: "00000000-0000-4000-8000-000000000002",
  clientId,
  valueNumber: 4,
  respondedAt: "2026-12-01T09:00:00.000Z",
});

describe("checklist outbox", () => {
  beforeEach(() => {
    (globalThis as unknown as { localStorage: MemoryStorage }).localStorage = new MemoryStorage();
  });

  it("de-duplicates by client id", () => {
    addToOutbox("u1", entry("a"));
    addToOutbox("u1", entry("a"));
    expect(readOutbox("u1")).toHaveLength(1);
  });

  it("keeps entries per user", () => {
    addToOutbox("u1", entry("a"));
    expect(readOutbox("u2")).toHaveLength(0);
  });

  it("sends in order and stops when the network fails", async () => {
    addToOutbox("u1", entry("a"));
    addToOutbox("u1", entry("b"));
    addToOutbox("u1", entry("c"));
    let calls = 0;
    const result = await flushOutbox("u1", async () => {
      calls += 1;
      if (calls === 2) throw new TypeError("Failed to fetch");
      return { ok: true };
    });
    expect(result.sent).toBe(1);
    expect(readOutbox("u1").map((e) => e.clientId)).toEqual(["b", "c"]);
  });

  it("drops answers the server rejects and reports them", async () => {
    addToOutbox("u1", entry("a"));
    const result = await flushOutbox("u1", async () => ({ ok: false, error: "Completed" }));
    expect(result.rejected).toHaveLength(1);
    expect(result.remaining).toBe(0);
  });
});
