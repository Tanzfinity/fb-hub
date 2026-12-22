import { describe, expect, it, vi } from "vitest";
import { createNeedsStore, NEEDS_FRESH_MS, type ActionItemSummary } from "./needs-store";
import { sharedNeedsFor } from "./needs-you";

const item = (over: Partial<ActionItemSummary> = {}): ActionItemSummary => ({
  kind: "task_overdue",
  ref_id: "1",
  title: "Deep clean",
  detail: "",
  link: "/app/x/tasks/1",
  severity: 2,
  escalated: false,
  due_at: null,
  snoozed_until: null,
  location_id: null,
  owner_name: null,
  ...over,
});
const body = { ok: true, items: [item()], counts: { "/app/x/tasks": 1 }, late: [] };
const ok = async () => Response.json(body);
const URL_ = "/app/x/needs";

describe("the shared needs store", () => {
  it("reads once for everyone who asks, then keeps the answer for a minute", async () => {
    let now = 0;
    const get = vi.fn(ok);
    const s = createNeedsStore(get, () => now);
    const first = s.ensure(URL_);
    expect(s.get().status).toBe("pending");
    await Promise.all([first, s.ensure(URL_), s.ensure(URL_, { fresh: true })]);
    await s.ensure(URL_);
    expect(get).toHaveBeenCalledTimes(1);
    expect(s.get()).toMatchObject({ status: "ready", counts: { "/app/x/tasks": 1 } });
    now = NEEDS_FRESH_MS;
    const again = s.ensure(URL_);
    expect(s.get().status).toBe("ready");
    await again;
    expect(get).toHaveBeenCalledTimes(2);
  });

  it.each<[string, () => Promise<Response>]>([
    ["503", async () => Response.json({ ok: false }, { status: 503 })],
    ["offline", async () => Promise.reject(new Error("offline"))],
    ["not JSON", async () => new Response("<html>")],
  ])("keeps a failure (%s) as a failure until Try again", async (_n, bad) => {
    const get = vi.fn(bad);
    const s = createNeedsStore(get);
    await s.ensure(URL_);
    expect(s.get().status).toBe("failed");
    expect(s.get()).not.toHaveProperty("counts");
    await s.ensure(URL_);
    expect(get).toHaveBeenCalledTimes(1);
    get.mockImplementation(ok);
    await s.ensure(URL_, { fresh: true });
    expect(s.get().status).toBe("ready");
  });

  it("takes a published result, tells listeners, and drops an older answer on its way", async () => {
    let answer: (r: Response) => void = () => {};
    const s = createNeedsStore(() => new Promise((r) => (answer = r)));
    const heard = vi.fn();
    s.subscribe(heard);
    const read = s.ensure(URL_);
    s.publish({ ok: true, items: [], counts: {} });
    answer(Response.json(body));
    await read;
    expect(s.get()).toMatchObject({ status: "ready", items: [], late: [] });
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it("forgets everything on clear, including an answer still on its way", async () => {
    let answer: (r: Response) => void = () => {};
    const s = createNeedsStore(() => new Promise((r) => (answer = r)));
    const read = s.ensure(URL_);
    s.clear();
    answer(Response.json(body));
    await read;
    expect(s.get()).toEqual({ status: "idle" });
  });
});

describe("a dropdown's part of the shared read", () => {
  it("shows its own area's items, loading, or the error with Try again", () => {
    const ready = {
      status: "ready" as const,
      at: 0,
      items: [item(), item({ kind: "stock_low", title: "Milk", link: "/app/x/stock" })],
      counts: {},
      late: [],
    };
    expect(sharedNeedsFor(ready, "fnb")).toEqual({
      status: "ready",
      items: [{ title: "Milk", detail: "", href: "/app/x/stock", urgent: false }],
    });
    expect(sharedNeedsFor({ status: "pending" }, "fnb")).toEqual({ status: "loading" });
    expect(sharedNeedsFor({ status: "failed", at: 0 }, "fnb")).toEqual({ status: "error" });
  });
});
