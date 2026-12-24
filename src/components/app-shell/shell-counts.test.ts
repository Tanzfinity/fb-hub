import { describe, expect, it } from "vitest";
import { createShellCountsStore } from "./shell-counts";

const URL = "/app/x/tab-counts";
const FULL = { counts: {}, late: [], badges: { regulatory: 1 } };

function setup(answer: unknown = FULL, ok = true) {
  const calls: string[] = [];
  let t = 1_000_000;
  const get = (async (u: string) => {
    calls.push(u);
    return new Response(JSON.stringify(answer), { status: ok ? 200 : 503 });
  }) as unknown as typeof fetch;
  const store = createShellCountsStore(get, () => t);
  return { store, calls, tick: (ms: number) => (t += ms) };
}

describe("shell badges store (17/12/2026; the work list has its own store since 24/12/2026)", () => {
  it("shares one request, keeps the answer for a minute, then reads again", async () => {
    const { store, calls, tick } = setup();
    await Promise.all([store.badges(URL, ["regulatory"]), store.badges(URL, ["regulatory"])]);
    tick(59_000);
    expect(await store.badges(URL, ["regulatory"])).toEqual({ regulatory: 1 });
    expect(calls).toEqual([`${URL}?b=regulatory`]);
    tick(2_000);
    await store.badges(URL, ["regulatory"]);
    expect(calls).toHaveLength(2);
  });

  it("gives null and keeps nothing when the answer fails, so no badge shows", async () => {
    const { store, calls } = setup(null, false);
    expect(await store.badges(URL, ["regulatory"])).toBeNull();
    await store.badges(URL, ["regulatory"]);
    expect(calls).toHaveLength(2);
  });

  it("makes no request when nothing is asked for", async () => {
    const { store, calls } = setup();
    expect(await store.badges(URL, [])).toEqual({});
    expect(calls).toHaveLength(0);
  });

  it("forgets everything when cleared, including an answer still on its way", async () => {
    let finish: (r: Response) => void = () => {};
    let asks = 0;
    const store = createShellCountsStore(
      (() => (asks++, new Promise<Response>((res) => (finish = res)))) as unknown as typeof fetch,
      () => 1_000,
    );
    const asked = store.badges(URL, ["regulatory"]);
    store.clear();
    finish(new Response(JSON.stringify(FULL)));
    expect(await asked).toBeNull();
    void store.badges(URL, ["regulatory"]);
    expect(asks).toBe(2);
  });
});
