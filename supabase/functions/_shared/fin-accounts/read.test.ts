// Task 4 of Finance Part 5 on the side of the Edge Function: which months are asked for, what is handed to the database, and what stops a
// reading. The database's own rules are in supabase/tests/fin_link_reads_test.sql.
import { describe, expect, it, vi } from "vitest";
import {
  createMockXero,
  practiceTransport,
} from "../../../../src/core/integrations/accounts/mock-xero.ts";
import { netProfit, packKeys } from "../../../../src/core/integrations/accounts/provider.ts";
import type { Transport } from "../../../../src/core/integrations/types.ts";
import { handleAccounts, type Deps } from "./handler.ts";
import type { ReadRow } from "./read.ts";

const ORG = "00000000-0000-4000-8000-00000000000a";
const LINK = "00000000-0000-4000-8000-00000000000c";
const B = "11111111-0000-4000-8000-000000000001";
const DUBLIN = "11111111-0000-4000-8000-000000000003";
const DEPARTMENT = "55555555-0000-4000-8000-000000000001";
const KEY = packKeys({ access: "ACCESS", refresh: "REFRESH", expiresAt: "2027-01-01T10:30:00Z" });
const ready = (org = B) => [{ state: "ready", key: KEY, external_id: org }];
const claim = (more: object = {}) => ({
  link: LINK,
  provider: "xero",
  split: null,
  months: ["2026-12", "2026-11"],
  ...more,
});
type Answer = unknown | ((args: Record<string, unknown>, nth: number) => unknown);

function setup(answers: Record<string, Answer>, transport: Transport = practiceTransport) {
  const calls: [string, string, Record<string, unknown>][] = [];
  const rpc = (who: string) => async (name: string, args: Record<string, unknown>) => {
    const nth = calls.filter(([, n]) => n === name).length;
    calls.push([who, name, args]);
    const all: Record<string, Answer> = {
      fin_link_take_key: ready(),
      fin_link_checked: true,
      fin_link_lost: true,
      fin_link_save_read: "changed",
      fin_link_read_done: true,
      ...answers,
    };
    if (!(name in all)) return { data: null, error: { code: "XX000", message: `no ${name}` } };
    const given = all[name];
    const a = typeof given === "function" ? given(args, nth) : given;
    return a instanceof Error
      ? { data: null, error: { code: a.name, message: a.message } }
      : { data: a, error: null };
  };
  const log = vi.fn();
  const asked = vi.fn<Transport>(transport);
  const deps: Deps = {
    user: async (t) => (t === "person" ? "user-1" : null),
    isSchedule: async (t) => t === "service",
    asUser: () => rpc("user"),
    asService: () => rpc("service"),
    xero: { clientId: "CLIENT", clientSecret: "CLIENT-SECRET" },
    siteUrl: "https://hub.example",
    transport: asked,
    sleep: async () => {},
    log,
  };
  const send = async (body: object, token = "service") => {
    const res = await handleAccounts(
      new Request("https://x.example", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      }),
      deps,
    );
    return { status: res.status, body: await res.json() };
  };
  const of = (name: string) => calls.filter(([, n]) => n === name).map(([, , args]) => args);
  return { send, calls, of, log, asked };
}
const once = (c: object) => (_: unknown, nth: number) => (nth === 0 ? c : null);
const night = { action: "nightly" };
const now = { action: "read", org: ORG, link: LINK };
const no = (code: string, message: string) => Object.assign(new Error(message), { name: code });
const net = (rows: ReadRow[]) => netProfit(rows.map((r) => ({ ...r, pence: BigInt(r.pence) })));

describe("who may start a reading", () => {
  it("the schedule only the night's, a person only their own", async () => {
    const { send, calls } = setup({});
    expect((await send(night, "person")).status).toBe(403);
    expect((await send(night, "stranger")).status).toBe(401);
    expect((await send(now, "service")).status).toBe(403);
    expect((await send({ ...now, action: "splits" }, "service")).status).toBe(403);
    expect(calls).toEqual([]);
  });
});

describe("the night", () => {
  it("reads one company after the other, each month asked for, as the service role", async () => {
    const { send, calls, of } = setup({
      fin_link_claim: (_: unknown, nth: number) => (nth < 2 ? claim() : null),
    });
    expect((await send(night)).body).toEqual({ read: 2, failed: 0 });
    expect(new Set(calls.map(([who]) => who))).toEqual(new Set(["service"]));
    expect(of("fin_link_claim")[0].p_link).toBeNull();
    const saved = of("fin_link_save_read");
    expect(saved.map((s) => s.p_month)).toEqual([
      "2026-12-01",
      "2026-11-01",
      "2026-12-01",
      "2026-11-01",
    ]);
    expect(saved[1]).toMatchObject({ p_link: LINK, p_own_pence: "485165", p_problem: null });
    expect((saved[1].p_rows as ReadRow[])[0]).toEqual({
      id: "66666666-0000-4000-8000-000000000001",
      name: "Food sales",
      section: "income",
      option: null,
      pence: "922005",
    });
    expect(of("fin_link_read_done")).toEqual(
      [0, 1].map((i) => ({
        p_link: LINK,
        p_worker: of("fin_link_claim")[i].p_worker,
        p_problem: null,
      })),
    );
  });
  it("a split: its own net profit is asked for without it, and archived options are known", async () => {
    const { send, of, asked } = setup({
      fin_link_claim: once(claim({ split: DEPARTMENT, months: ["2026-11"] })),
    });
    expect((await send(night)).body).toEqual({ read: 1, failed: 0 });
    const urls = asked.mock.calls.map(([c]) => c.url);
    expect(urls.filter((u) => u.includes("TrackingCategories"))[0]).toContain(
      "includeArchived=true",
    );
    expect(urls.filter((u) => u.includes("ProfitAndLoss"))).toHaveLength(2);
    const [s] = of("fin_link_save_read");
    const rows = s.p_rows as ReadRow[];
    expect(s.p_own_pence).toBe("485165");
    expect(net(rows)).toBe(BigInt("485165"));
    expect(new Set(rows.map((r) => r.option))).toEqual(
      new Set([
        "55555555-0000-4000-8000-000000000011",
        "55555555-0000-4000-8000-000000000012",
        null,
      ]),
    );
  });
  it("a split that is gone, or another currency: no month is asked for", async () => {
    const gone = setup({ fin_link_claim: once(claim({ split: "other" })) });
    await gone.send(night);
    const euro = setup({ fin_link_claim: once(claim()), fin_link_take_key: ready(DUBLIN) });
    await euro.send(night);
    for (const [s, why] of [
      [gone, "split_gone"],
      [euro, "currency"],
    ] as const) {
      expect(s.of("fin_link_save_read")).toEqual([]);
      expect(s.of("fin_link_read_done")[0].p_problem).toBe(why);
    }
  });
  it("a month that can't be understood is told, and the others are read", async () => {
    const { send, of } = setup({ fin_link_claim: once(claim()) }, async (r) =>
      r.url.includes("fromDate=2026-12") ? { status: 200, text: "{}" } : practiceTransport(r),
    );
    expect((await send(night)).body).toEqual({ read: 1, failed: 0 });
    expect(of("fin_link_save_read").map((s) => [s.p_problem, s.p_rows === null])).toEqual([
      ["unreadable", true],
      [null, false],
    ]);
  });
  it("too many calls, Xero down, no network: stops, says which, and keeps what was read", async () => {
    for (const [answer, why] of [
      [{ status: 429, text: "", headers: { "x-rate-limit-problem": "day" } }, "busy"],
      [{ status: 500, text: "SECRET" }, "failed"],
      [null, "failed"],
    ] as const) {
      const { send, of, log } = setup({ fin_link_claim: once(claim()) }, async (r) => {
        if (!r.url.includes("fromDate=2026-11")) return practiceTransport(r);
        if (!answer) throw new Error("SECRET");
        return answer;
      });
      expect((await send(night)).body).toEqual({ read: 0, failed: 1 });
      expect(of("fin_link_save_read")).toHaveLength(1);
      expect(of("fin_link_read_done")[0].p_problem).toBe(why);
      expect(JSON.stringify(log.mock.calls)).not.toMatch(/SECRET|Food|4851|485165/);
    }
  });
  it("one company's fault doesn't keep the next away", async () => {
    const { send, of } = setup({
      fin_link_claim: (_: unknown, nth: number) => [claim(), claim({ link: ORG })][nth] ?? null,
      fin_link_take_key: (args: Record<string, unknown>) =>
        args.p_link === LINK ? [{ state: "sign_in_again", key: null, external_id: B }] : ready(),
    });
    expect((await send(night)).body).toEqual({ read: 1, failed: 1 });
    expect(of("fin_link_read_done").map((d) => d.p_problem)).toEqual(["sign_in_again", null]);
  });
  it("removed inside Xero: the database is told with which key", async () => {
    const { send, of } = setup({
      fin_link_claim: once(claim()),
      fin_link_take_key: ready("gone"),
    });
    await send(night);
    expect(of("fin_link_lost")).toEqual([{ p_link: LINK, p_key: KEY }]);
    expect(of("fin_link_read_done")[0].p_problem).toBe("sign_in_again");
  });
  it("ended or split anew while it was read: no more calls", async () => {
    const { send, of, asked } = setup({
      fin_link_claim: once(claim()),
      fin_link_save_read: "gone",
    });
    await send(night);
    expect(of("fin_link_save_read")).toHaveLength(1);
    expect(asked.mock.calls.filter(([c]) => c.url.includes("ProfitAndLoss"))).toHaveLength(1);
  });
  it("Taventra Hub's own id is missing: said, and the company is let go", async () => {
    const s = setup({ fin_link_claim: once(claim({ provider: "quickbooks" })) });
    expect((await s.send(night)).body).toEqual({ read: 0, failed: 1 });
    expect(s.of("fin_link_read_done")[0].p_problem).toBe("not_set_up");
  });
  it("stops in time", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const { send, of } = setup({
        fin_link_claim: () => claim(),
        fin_link_save_read: () => {
          vi.setSystemTime(Date.now() + 70_000);
          return "changed";
        },
      });
      expect((await send(night)).body).toEqual({ read: 1, failed: 0 });
      expect(of("fin_link_claim")).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("read now", () => {
  it("is counted as the person first, and says nothing about figures", async () => {
    const { send, calls, of } = setup({ fin_link_read_now: null, fin_link_claim: once(claim()) });
    expect((await send(now, "person")).body).toEqual({ read: true });
    expect(calls[0].slice(0, 2)).toEqual(["user", "fin_link_read_now"]);
    expect(of("fin_link_claim")[0].p_link).toBe(LINK);
  });
  it("too soon: the database's own words, and nobody is asked", async () => {
    const { send, calls, asked } = setup({ fin_link_read_now: no("22023", "Again at 14:20.") });
    expect((await send(now, "person")).body).toEqual({
      error: "refused",
      message: "Again at 14:20.",
    });
    expect(calls).toHaveLength(1);
    expect(asked).not.toHaveBeenCalled();
  });
  it("somebody is reading it already", async () => {
    const { send } = setup({ fin_link_read_now: null, fin_link_claim: null });
    expect((await send(now, "person")).body).toEqual({ error: "reading" });
  });
});

describe("choosing a split", () => {
  const ask = { action: "splits", org: ORG, link: LINK };
  const companies = [{ id: ORG, link: { id: LINK, provider: "xero" } }];
  it("gives names and ids of what is in use", async () => {
    const { send } = setup({ fin_link_check: 19, fin_links: { provider: "xero", companies } });
    const { body } = await send(ask, "person");
    expect(body.splits).toEqual([
      {
        id: DEPARTMENT,
        name: "Department",
        options: [
          { id: "55555555-0000-4000-8000-000000000011", name: "Restaurant" },
          { id: "55555555-0000-4000-8000-000000000012", name: "Rooms" },
        ],
      },
    ]);
  });
  it("a refusal takes no key", async () => {
    const { send, calls } = setup({ fin_link_check: no("42501", "No.") });
    expect((await send(ask, "person")).body).toEqual({ error: "refused", message: "No." });
    expect(calls).toHaveLength(1);
  });
});

describe("the practice Xero", () => {
  const mock = createMockXero("https://hub.example/practice");
  const keys = { access: "", refresh: "", expiresAt: "" };
  it("split and not split agree in every month, and months differ", async () => {
    const [split] = await mock.splits(keys, B, true);
    expect(split.options.map((o) => o.name)).toContain("Old bar");
    const profits = new Set<string>();
    for (const org of [B, "11111111-0000-4000-8000-000000000002"])
      for (let i = 1; i <= 12; i++) {
        const month = `2026-${String(i).padStart(2, "0")}`;
        const whole = await mock.profitAndLoss(keys, org, month);
        const parts = await mock.profitAndLoss(keys, org, month, split);
        expect(netProfit(parts)).toBe(netProfit(whole));
        profits.add(netProfit(whole).toString());
      }
    expect(profits.size).toBeGreaterThan(12);
  });
});
