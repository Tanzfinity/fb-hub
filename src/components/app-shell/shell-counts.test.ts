import { describe, expect, it } from "vitest";
import { createShellCountsStore } from "./shell-counts";

const URL = "/app/x/tab-counts";
const TABS = ["/app/x/rota", "/app/x/requests"];
const OTHER = ["/app/x/tasks"];

function setup(answer: unknown = null, ok = true) {
  const calls: string[] = [];
  let t = 1_000_000;
  const get = (async (u: string) => {
    calls.push(u);
    return new Response(JSON.stringify(answer), { status: ok ? 200 : 503 });
  }) as unknown as typeof fetch;
  const store = createShellCountsStore(get, () => t);
  return { store, calls, tick: (ms: number) => (t += ms) };
}
const todo = (link: string, due_at: string | null = null) => ({
  link,
  snoozed_until: null,
  due_at,
  kind: "task_overdue",
});
const FULL = {
  counts: {},
  late: [],
  source: {
    items: [todo("/app/x/rota"), todo("/app/x/rota/w1"), todo("/app/x/tasks")],
    own: 3,
    at: 100,
  },
  badges: { approvals: 4, regulatory: 1 },
};

describe("shell counts store (17/12/2026)", () => {
  it("asks for the badges apart from the tabs, so a slow Action Centre never holds them up", async () => {
    const { store, calls } = setup(FULL);
    const [tabs, badges] = await Promise.all([
      store.tabs(URL, TABS),
      store.badges(URL, ["approvals", "regulatory"]),
    ]);
    expect(calls.sort()).toEqual([`${URL}?b=approvals&b=regulatory`, `${URL}?i=1`]);
    expect(tabs).toEqual({ counts: { "/app/x/rota": 2, "/app/x/requests": 3 }, late: [] });
    expect(badges).toEqual({ approvals: 4, regulatory: 1 });
  });

  it("shares one request between two asks for the same thing at once", async () => {
    const { store, calls } = setup(FULL);
    await Promise.all([store.badges(URL, ["approvals"]), store.badges(URL, ["approvals"])]);
    await Promise.all([store.tabs(URL, TABS), store.tabs(URL, TABS)]);
    expect(calls).toHaveLength(2);
  });

  it("reuses both for a minute, then reads them again", async () => {
    const { store, calls, tick } = setup(FULL);
    await Promise.all([store.tabs(URL, TABS), store.badges(URL, ["approvals"])]);
    tick(59_000);
    await Promise.all([store.tabs(URL, TABS), store.badges(URL, ["approvals"])]);
    expect(calls).toHaveLength(2);
    tick(2_000);
    await Promise.all([store.tabs(URL, TABS), store.badges(URL, ["approvals"])]);
    expect(calls).toHaveLength(4);
  });

  it("counts another area from the same list, without asking again (22/12/2026)", async () => {
    const { store, calls } = setup(FULL);
    await Promise.all([store.tabs(URL, TABS), store.badges(URL, ["approvals"])]);
    const other = await store.tabs(URL, OTHER);
    expect(calls).toHaveLength(2);
    expect(other).toEqual({ counts: { "/app/x/tasks": 1 }, late: [] });
  });

  it("uses the list a page has read for itself, and tells whoever is showing counts", async () => {
    const { store, calls, tick } = setup(FULL);
    let told = 0;
    const stop = store.onGiven(() => told++);
    expect(store.known(URL, OTHER)).toBeNull();
    store.give(URL, { items: [todo("/app/x/tasks"), todo("/app/x/tasks/2")], own: 0, at: 100 });
    expect(told).toBe(1);
    expect(store.known(URL, OTHER)?.counts).toEqual({ "/app/x/tasks": 2 });
    expect((await store.tabs(URL, OTHER))?.counts).toEqual({ "/app/x/tasks": 2 });
    expect(calls).toHaveLength(0);
    // Another business has its own list, and the copy lasts a minute.
    expect(store.known("/app/y/tab-counts", ["/app/y/tasks"])).toBeNull();
    tick(61_000);
    expect(store.known(URL, OTHER)).toBeNull();
    stop();
    store.give(URL, { items: [], own: 0, at: 200 });
    expect(told).toBe(1);
  });

  it("reads the badges afresh when asked (the Approvals pages)", async () => {
    const { store, calls } = setup(FULL);
    await store.badges(URL, ["approvals"]);
    await store.badges(URL, ["approvals"], { fresh: true });
    expect(calls).toEqual([`${URL}?b=approvals`, `${URL}?b=approvals`]);
  });

  it("gives null and keeps nothing when the answer fails, so no badge shows", async () => {
    const { store, calls } = setup(null, false);
    expect(await store.badges(URL, ["approvals"])).toBeNull();
    expect(await store.tabs(URL, TABS)).toBeNull();
    await store.badges(URL, ["approvals"]);
    expect(calls).toHaveLength(3);
  });

  it("makes no request when nothing is asked for", async () => {
    const { store, calls } = setup(FULL);
    expect(await store.badges(URL, [])).toEqual({});
    expect(await store.tabs(URL, [])).toEqual({ counts: {}, late: [] });
    expect(calls).toHaveLength(0);
  });
});

describe("shell counts never go back in time (review, 22/12/2026)", () => {
  const one = (at: number) => ({ items: [todo("/app/x/tasks")], own: 0, at });
  const none = (at: number) => ({ items: [], own: 0, at });

  it("ignores an older list a page gives again (browser Back), however late", () => {
    const { store, tick } = setup(FULL);
    store.give(URL, one(100));
    store.give(URL, none(200));
    store.give(URL, one(100));
    expect(store.known(URL, OTHER)?.counts).toEqual({});
    tick(61_000);
    store.give(URL, one(100));
    expect(store.known(URL, OTHER)).toBeNull();
    // Giving the same list again does not make it new either.
    store.give(URL, none(200));
    expect(store.known(URL, OTHER)).toBeNull();
  });

  it("ignores a slow answer older than the list a page has given since", async () => {
    let finish: (r: Response) => void = () => {};
    const store = createShellCountsStore(
      (() => new Promise<Response>((res) => (finish = res))) as unknown as typeof fetch,
      () => 1_000,
    );
    const asked = store.tabs(URL, OTHER);
    store.give(URL, none(200));
    finish(new Response(JSON.stringify({ counts: {}, late: [], source: one(100) })));
    expect((await asked)?.counts).toEqual({});
    expect(store.known(URL, OTHER)?.counts).toEqual({});
  });

  it("forgets everything when cleared, including an answer still on its way", async () => {
    let finish: (r: Response) => void = () => {};
    const store = createShellCountsStore(
      (() => new Promise<Response>((res) => (finish = res))) as unknown as typeof fetch,
      () => 1_000,
    );
    const asked = store.tabs(URL, OTHER);
    store.clear();
    finish(new Response(JSON.stringify({ counts: {}, late: [], source: one(100) })));
    expect(await asked).toBeNull();
    expect(store.known(URL, OTHER)).toBeNull();
  });

  it("reads the badges again after a clear", async () => {
    const { store, calls } = setup(FULL);
    await store.badges(URL, ["approvals"]);
    store.clear();
    await store.badges(URL, ["approvals"]);
    expect(calls).toHaveLength(2);
  });
});

describe("badgesFresh (the approvals badge follows the person's own decisions)", () => {
  const A = "/app/x/approvals";
  it("reads afresh on the Approvals pages and on the first page after them", async () => {
    const { badgesFresh } = await import("./shell-counts");
    expect(badgesFresh(undefined, A, A)).toBe(true);
    expect(badgesFresh("/app/x/tasks", `${A}/leave`, A)).toBe(true);
    expect(badgesFresh(`${A}/leave`, "/app/x/tasks", A)).toBe(true);
  });
  it("uses the minute's copy elsewhere, and never mistakes a longer name", async () => {
    const { badgesFresh } = await import("./shell-counts");
    expect(badgesFresh("/app/x/tasks", "/app/x/rota", A)).toBe(false);
    expect(badgesFresh(undefined, "/app/x/approvals-old", A)).toBe(false);
  });
});
