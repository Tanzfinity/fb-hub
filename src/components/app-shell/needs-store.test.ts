import { describe, expect, it, vi } from "vitest";
import {
  createNeedsStore,
  NEEDS_FRESH_MS,
  NEEDS_RETRY_MS,
  type ActionItemSummary,
} from "./needs-store";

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
const body = { ok: true, readAt: 100, items: [item()], counts: { "/app/x/tasks": 1 }, late: [] };
const ok = async () => Response.json(body);
const URL_ = "/app/x/needs";

describe("the shared needs store", () => {
  it("reads once for everyone who asks, then keeps the answer for five minutes", async () => {
    let now = 0;
    const get = vi.fn(ok);
    const s = createNeedsStore(get, () => now);
    const first = s.ensure(URL_);
    expect(s.get().status).toBe("pending");
    await Promise.all([first, s.ensure(URL_), s.ensure(URL_, { fresh: true })]);
    await s.ensure(URL_);
    expect(get).toHaveBeenCalledTimes(1);
    expect(s.get()).toMatchObject({ status: "ready", counts: { "/app/x/tasks": 1 } });
    now = 5 * 60_000 - 1;
    await s.ensure(URL_);
    expect(get).toHaveBeenCalledTimes(1);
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

  it("asks again a minute after a failure, not five", async () => {
    let now = 0;
    const get = vi.fn(async () => Response.json({ ok: false }, { status: 503 }));
    const s = createNeedsStore(get, () => now);
    await s.ensure(URL_);
    now = NEEDS_RETRY_MS - 1;
    await s.ensure(URL_);
    expect(get).toHaveBeenCalledTimes(1);
    now = 60_000;
    await s.ensure(URL_);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("takes the list a page has read, tells listeners, and drops an older answer on its way", async () => {
    let answer: (r: Response) => void = () => {};
    const s = createNeedsStore(() => new Promise((r) => (answer = r)));
    const heard = vi.fn();
    s.subscribe(heard);
    const read = s.ensure(URL_);
    s.give({ ok: true, readAt: 200, items: [], counts: {} });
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

describe("a page handing over its own list", () => {
  const page = (readAt: number, titles: string[]) => ({
    ok: true as const,
    readAt,
    items: titles.map((title) => item({ title })),
    counts: {},
  });

  it("needs no read of its own, and ignores an older list (browser Back)", async () => {
    const get = vi.fn(ok);
    const s = createNeedsStore(get, () => 1);
    s.give(page(200, ["New"]));
    s.give(page(100, ["Old"]));
    s.give(page(200, []));
    s.give({ ok: false, readAt: 150 });
    expect(s.get()).toMatchObject({ status: "ready", items: [{ title: "New" }] });
    await s.ensure(URL_);
    expect(get).not.toHaveBeenCalled();
    s.give(page(300, ["Newer"]));
    expect(s.get()).toMatchObject({ items: [{ title: "Newer" }] });
  });

  it("keeps a page's failure as a failure, never an empty list", () => {
    const s = createNeedsStore(vi.fn(ok));
    s.give(page(200, ["New"]));
    s.give({ ok: false, readAt: 300 });
    expect(s.get().status).toBe("failed");
  });
});

describe("the numbers between two full page loads", () => {
  const boxed = () => {
    let held: string | null = null;
    return {
      read: () => held,
      write: (v: string) => void (held = v),
      remove: () => void (held = null),
    };
  };
  const load = (box: ReturnType<typeof boxed>, owner: string, now: () => number) => {
    const get = vi.fn(ok);
    const s = createNeedsStore(get, now, box);
    s.begin(owner);
    return { s, get };
  };

  it("are kept for five minutes for the same person, as numbers only", async () => {
    let now = 1_000;
    const box = boxed();
    await load(box, "org:me", () => now).s.ensure(URL_);
    expect(box.read()).not.toMatch(/Deep clean|tasks\/1/);
    now += 299_000;
    const next = load(box, "org:me", () => now);
    await next.s.ensure(URL_);
    expect(next.get).not.toHaveBeenCalled();
    expect(next.s.get()).toMatchObject({ status: "kept", count: 1 });
    now += 2_000;
    await next.s.ensure(URL_);
    expect(next.get).toHaveBeenCalledTimes(1);
    expect(next.s.get().status).toBe("ready");
  });

  it("never show for someone else, after leaving, after a failure, or when the list is asked for", async () => {
    const box = boxed();
    const first = load(box, "org:me", () => 1);
    await first.s.ensure(URL_);
    const other = load(box, "org:them", () => 2);
    await other.s.ensure(URL_);
    expect(other.get).toHaveBeenCalledTimes(1);
    const fresh = load(box, "org:them", () => 3);
    await fresh.s.ensure(URL_, { fresh: true });
    expect(fresh.get).toHaveBeenCalledTimes(1);
    fresh.s.give({ ok: false, readAt: 999 });
    expect(box.read()).toBeNull();
    await fresh.s.ensure(URL_, { fresh: true });
    expect(box.read()).not.toBeNull();
    fresh.s.clear();
    expect(box.read()).toBeNull();
  });
});
