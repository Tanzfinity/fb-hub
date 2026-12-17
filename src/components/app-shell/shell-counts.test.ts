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
const FULL = {
  counts: { "/app/x/rota": 2 },
  late: [],
  badges: { approvals: 4, regulatory: 1 },
};

describe("shell counts store (17/12/2026)", () => {
  it("asks for the badges apart from the tabs, so a slow Action Centre never holds them up", async () => {
    const { store, calls } = setup(FULL);
    const [tabs, badges] = await Promise.all([
      store.tabs(URL, TABS),
      store.badges(URL, ["approvals", "regulatory"]),
    ]);
    expect(calls.sort()).toEqual([
      `${URL}?b=approvals&b=regulatory`,
      `${URL}?h=%2Fapp%2Fx%2Frota&h=%2Fapp%2Fx%2Frequests`,
    ]);
    expect(tabs).toEqual({ counts: { "/app/x/rota": 2 }, late: [] });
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

  it("asks only for the new area's tabs while the badges are fresh", async () => {
    const { store, calls } = setup(FULL);
    await Promise.all([store.tabs(URL, TABS), store.badges(URL, ["approvals"])]);
    await Promise.all([store.tabs(URL, OTHER), store.badges(URL, ["approvals"])]);
    expect(calls).toHaveLength(3);
    expect(calls[2]).toBe(`${URL}?h=%2Fapp%2Fx%2Ftasks`);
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
