// R1–R4 of Finance Part 5, task 3, on the side of the Edge Function. The database is a list of answers here; its own
// rules are in supabase/tests/fin_links_test.sql.
import { describe, expect, it, vi } from "vitest";
import { practiceTransport } from "../../../../src/core/integrations/accounts/mock-xero.ts";
import { packKeys } from "../../../../src/core/integrations/accounts/provider.ts";
import type { Transport } from "../../../../src/core/integrations/types.ts";
import { handleAccounts, type Deps } from "./handler.ts";

const ORG = "00000000-0000-4000-8000-00000000000a";
const COMPANY = "00000000-0000-4000-8000-00000000000b";
const LINK = "00000000-0000-4000-8000-00000000000c";
const START = "00000000-0000-4000-8000-00000000000d";
const STATE = "a".repeat(64);
const B = "11111111-0000-4000-8000-000000000001";
const KEY = packKeys({
  access: "ACCESS-SECRET",
  refresh: "REFRESH-SECRET",
  expiresAt: "2027-01-01T10:30:00Z",
});

type Answers = Record<string, unknown>;
function links(provider: string, link: object | null = null) {
  return { provider, companies: [{ id: COMPANY, link }] };
}
const LIVE = { id: LINK, can_send: false, reads_bank: true, bills_in: "taventra" };

function setup(answers: Answers, more: Partial<Deps> = {}) {
  const calls: [string, string, Record<string, unknown>][] = [];
  const rpc = (who: string) => async (name: string, args: Record<string, unknown>) => {
    calls.push([who, name, args]);
    if (!(name in answers)) return { data: null, error: { code: "XX000", message: `no ${name}` } };
    const a = answers[name];
    return a instanceof Error
      ? { data: null, error: { code: a.name, message: a.message } }
      : { data: a, error: null };
  };
  const log = vi.fn();
  const transport = vi.fn<Transport>(async (r) =>
    r.url.includes("/connect/token")
      ? {
          status: 200,
          text: '{"access_token":"ACCESS-SECRET","refresh_token":"REFRESH-SECRET","expires_in":1800}',
        }
      : practiceTransport(r),
  );
  const deps: Deps = {
    user: async (t) => (t === "person" ? "user-1" : null),
    asUser: (t) => rpc(`user ${t}`),
    asService: () => rpc("service"),
    xero: { clientId: "CLIENT", clientSecret: "CLIENT-SECRET" },
    siteUrl: "https://hub.example",
    transport,
    photo: async () => null,
    sleep: async () => {},
    log,
    ...more,
  };
  const send = async (body: unknown, token: string | null = "person") => {
    const res = await handleAccounts(
      new Request("https://x.example", {
        method: "POST",
        headers: token ? { authorization: `Bearer ${token}` } : {},
        body: typeof body === "string" ? body : JSON.stringify(body),
      }),
      deps,
    );
    return { status: res.status, body: await res.json() };
  };
  return { send, calls, log, transport };
}
const no = (code: string, message: string) => Object.assign(new Error(message), { name: code });
const BEGUN = { slug: "oak", start: START, provider: "xero", options: null };

describe("R4 who may call it", () => {
  const start = { action: "start", org: ORG, company: COMPANY, slug: "oak" };
  it("nobody without a session; a key of ours is no session", async () => {
    const { send, calls } = setup({});
    expect((await send(start, null)).status).toBe(401);
    expect((await send(start, "stranger")).status).toBe(401);
    expect((await send(start, "service")).status).toBe(401);
    expect((await send("{", null)).status).toBe(401);
    expect(calls).toEqual([]);
  });
  it("only the four actions, with fields of the right shape", async () => {
    const { send, calls } = setup({});
    for (const body of [
      "",
      "null",
      "x".repeat(20_000),
      {},
      { action: "toString" },
      { ...start, org: "1 or 1=1" },
      { ...start, slug: "../evil" },
      { action: "return", state: "short", code: "c" },
      { action: "check", org: ORG },
    ])
      expect((await send(body)).status).toBe(400);
    expect(calls).toEqual([]);
  });
});

describe("starting", () => {
  const start = { action: "start", org: ORG, company: COMPANY, slug: "oak" };
  it("asks the database as the person and gives Xero's own address", async () => {
    const { send, calls } = setup({
      fin_links: links("xero", { ...LIVE, provider: "xero" }),
      fin_link_start: STATE,
    });
    const { body } = await send(start);
    const url = new URL(body.url);
    expect(url.origin).toBe("https://login.xero.com");
    expect(url.searchParams.get("state")).toBe(STATE);
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://hub.example/api/finance/accounts/return",
    );
    expect(url.searchParams.get("scope")).toContain("banksummary");
    expect(calls.map(([who, name]) => `${who} ${name}`)).toEqual([
      "user person fin_links",
      "user person fin_link_start",
    ]);
  });
  it("a practice sign-in is a page of ours", async () => {
    const { send } = setup(
      { fin_links: links("mock_xero"), fin_link_start: STATE },
      { xero: null },
    );
    expect((await send(start)).body.url).toBe(
      `/app/oak/finance/setup/accounts/practice?state=${STATE}`,
    );
  });
  it("without Taventra Hub's own id at Xero nothing is begun", async () => {
    const { send, calls } = setup({ fin_links: links("xero") }, { xero: null });
    expect((await send(start)).body).toEqual({ error: "not_set_up" });
    expect(calls).toHaveLength(1);
  });
  it("gives the database's own words for a refusal", async () => {
    const { send } = setup({
      fin_links: links("xero"),
      fin_link_start: no("22023", "Not available yet."),
    });
    expect((await send(start)).body).toEqual({ error: "refused", message: "Not available yet." });
  });
  it("and nothing of any other error", async () => {
    const { send, log } = setup({ fin_links: no("XX000", "secret detail") });
    expect((await send(start)).body).toEqual({ error: "failed" });
    expect(JSON.stringify(log.mock.calls)).not.toContain("secret");
  });
});

describe("R1 coming back", () => {
  const back = { action: "return", state: STATE, code: "CODE-SECRET" };
  it("an unknown or another person's start: no code is used", async () => {
    const { send, transport, calls } = setup({ fin_link_exchange: null });
    expect((await send(back)).body).toEqual({ error: "unknown" });
    expect(transport).not.toHaveBeenCalled();
    expect(calls).toEqual([["service", "fin_link_exchange", { p_state: STATE, p_user: "user-1" }]]);
  });
  it("used, old or switched off: says which, and no code is used", async () => {
    for (const why of ["over", "platform", "business"]) {
      const { send, transport } = setup({ fin_link_exchange: { slug: "oak", why } });
      expect((await send(back)).body).toEqual({ slug: "oak", error: why });
      expect(transport).not.toHaveBeenCalled();
    }
  });
  it("keeps the key with what was found, and gives neither away", async () => {
    const { send, calls, log } = setup({ fin_link_exchange: BEGUN, fin_link_keep_start: true });
    const { body } = await send(back);
    expect(body).toEqual({ slug: "oak", start: START });
    const [, , kept] = calls.find(([, name]) => name === "fin_link_keep_start")!;
    expect(kept).toMatchObject({ p_start: START });
    expect(kept.p_scopes).toContain("offline_access");
    expect(JSON.parse(String(kept.p_key)).refresh).toBe("REFRESH-SECRET");
    expect(kept.p_found).toContainEqual({ id: B, name: "Practice Brasserie Ltd", currency: "GBP" });
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/SECRET|Practice/);
  });
  it("a practice sign-in has no key", async () => {
    const { send, calls } = setup(
      { fin_link_exchange: { ...BEGUN, provider: "mock_xero" }, fin_link_keep_start: true },
      { xero: null },
    );
    expect((await send({ ...back, code: "practice" })).body).toEqual({ slug: "oak", start: START });
    expect(calls.at(-1)![2]).toMatchObject({ p_key: null, p_key_expires_at: null });
  });
  it("R3 cancelled: the start is used up, nothing is asked of Xero", async () => {
    const { send, transport, calls } = setup({ fin_link_exchange: BEGUN });
    expect((await send({ action: "return", state: STATE, cancelled: true })).body).toEqual({
      slug: "oak",
      error: "cancelled",
    });
    expect(calls).toHaveLength(1);
    expect(transport).not.toHaveBeenCalled();
  });
  it("no organisation, a dead code, Xero down: a word for each", async () => {
    const token = '{"access_token":"a","refresh_token":"r","expires_in":1800}';
    for (const [answer, error] of [
      [
        async (r: { url: string }) => ({
          status: 200,
          text: r.url.includes("token") ? token : "[]",
        }),
        "none",
      ],
      [
        async (r: Parameters<Transport>[0]) =>
          r.url.includes("token")
            ? { status: 200, text: token }
            : r.headers["xero-tenant-id"]
              ? { status: 403, text: "" }
              : practiceTransport(r),
        "none",
      ],
      [async () => ({ status: 400, text: '{"error":"invalid_grant"}' }), "over"],
      [async () => ({ status: 503, text: "SECRET" }), "failed"],
      [
        async () => {
          throw new Error("SECRET");
        },
        "failed",
      ],
    ] as [Transport, string][]) {
      const { send, log } = setup({ fin_link_exchange: BEGUN }, { transport: answer });
      expect((await send(back)).body).toEqual({ slug: "oak", error });
      expect(JSON.stringify(log.mock.calls)).not.toContain("SECRET");
    }
  });
});

describe("checking now", () => {
  const check = { action: "check", org: ORG, link: LINK };
  const answers = {
    fin_link_check: 19,
    fin_links: links("xero", { ...LIVE, provider: "xero" }),
    fin_link_take_key: [{ state: "ready", key: KEY, external_id: B }],
    fin_link_checked: true,
    fin_link_lost: true,
  };
  it("counts first, then looks once", async () => {
    const { send, calls } = setup(answers);
    expect((await send(check)).body).toEqual({ left: 19 });
    expect(calls[0].slice(0, 2)).toEqual(["user person", "fin_link_check"]);
    expect(calls.at(-1)).toEqual([
      "service",
      "fin_link_checked",
      { p_link: LINK, p_name: "Practice Brasserie Ltd" },
    ]);
  });
  it("a refusal takes no key", async () => {
    const { send, calls } = setup({ ...answers, fin_link_check: no("22023", "20 times today") });
    expect((await send(check)).body).toEqual({ error: "refused", message: "20 times today" });
    expect(calls).toHaveLength(1);
  });
  it("removed inside Xero: sign in again, and the database is told with which key", async () => {
    const { send, calls } = setup({
      ...answers,
      fin_link_take_key: [{ state: "ready", key: KEY, external_id: "gone" }],
    });
    expect((await send(check)).body).toEqual({ left: 19, error: "sign_in_again" });
    expect(calls.at(-1)).toEqual(["service", "fin_link_lost", { p_link: LINK, p_key: KEY }]);
  });
  it("Xero lists it and refuses it (the person lost access, or it is closed): sign in again", async () => {
    const { send, calls } = setup(answers, {
      transport: async (r) =>
        r.headers["xero-tenant-id"] ? { status: 403, text: "" } : practiceTransport(r),
    });
    expect((await send(check)).body).toEqual({ left: 19, error: "sign_in_again" });
    expect(calls.at(-1)).toEqual(["service", "fin_link_lost", { p_link: LINK, p_key: KEY }]);
  });
  it("switched off or Xero down: the link stays as it is", async () => {
    const off = setup({
      ...answers,
      fin_link_take_key: [{ state: "off", key: null, external_id: B }],
    });
    expect((await off.send(check)).body).toEqual({ left: 19, error: "off" });
    const down = setup(answers, { transport: async () => ({ status: 500, text: "" }) });
    expect((await down.send(check)).body).toEqual({ left: 19, error: "failed" });
    for (const s of [off, down]) expect(s.calls.map(([, n]) => n)).not.toContain("fin_link_lost");
  });
});

describe("telling Xero that it has ended", () => {
  const end = { action: "tell_ended", org: ORG, link: LINK };
  const answers = {
    fin_link_may_end: true,
    fin_links: links("xero", { ...LIVE, provider: "xero" }),
    fin_link_take_key: [{ state: "ready", key: KEY, external_id: B }],
  };
  it("takes off this organisation only", async () => {
    const { send, transport } = setup(answers);
    expect((await send(end)).body).toEqual({ told: true });
    expect(transport.mock.calls.filter(([c]) => c.method === "DELETE")).toHaveLength(1);
  });
  it("asks nobody when the person may not, or it has ended already", async () => {
    for (const [may, body] of [
      [no("42501", "No."), { error: "refused", message: "No." }],
      [false, { told: true }],
    ]) {
      const { send, transport, calls } = setup({ ...answers, fin_link_may_end: may });
      expect((await send(end)).body).toEqual(body);
      expect(calls).toHaveLength(1);
      expect(transport).not.toHaveBeenCalled();
    }
  });
  it("says so when Xero could not be told", async () => {
    const down = setup(answers, { transport: async () => ({ status: 500, text: "" }) });
    const off = setup({
      ...answers,
      fin_link_take_key: [{ state: "off", key: null, external_id: B }],
    });
    const none = setup(answers, { xero: null });
    for (const s of [down, off, none]) expect((await s.send(end)).body).toEqual({ told: false });
  });
});
