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
  options: [],
  months: ["2026-12", "2026-11"],
  bank_day: null,
  bills_from: null,
  paid_from: "2026-06-01",
  ...more,
});
type Answer = unknown | ((args: Record<string, unknown>, nth: number) => unknown);

function setup(
  answers: Record<string, Answer>,
  transport: Transport = practiceTransport,
  more: Partial<Deps> = {},
) {
  const calls: [string, string, Record<string, unknown>][] = [];
  const rpc = (who: string) => async (name: string, args: Record<string, unknown>) => {
    const nth = calls.filter(([, n]) => n === name).length;
    calls.push([who, name, args]);
    const all: Record<string, Answer> = {
      fin_link_take_key: ready(),
      fin_link_checked: true,
      fin_link_lost: true,
      fin_link_save_read: "changed",
      fin_link_save_bank: "saved",
      fin_link_save_bills: "saved",
      fin_link_save_sent: "saved",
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
    asUser: () => rpc("user"),
    asService: () => rpc("service"),
    xero: { clientId: "CLIENT", clientSecret: "CLIENT-SECRET" },
    siteUrl: "https://hub.example",
    transport: asked,
    photo: async () => null,
    sleep: async () => {},
    log,
    ...more,
  };
  const send = async (body: object, token: string | null = null) => {
    const res = await handleAccounts(
      new Request("https://x.example", {
        method: "POST",
        headers: token ? { authorization: `Bearer ${token}` } : {},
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
const JOB = "00000000-0000-4000-8000-00000000000e";
const night = { action: "nightly", job: JOB };
const now = { action: "read", org: ORG, link: LINK };
const no = (code: string, message: string) => Object.assign(new Error(message), { name: code });
const net = (rows: ReadRow[]) => netProfit(rows.map((r) => ({ ...r, pence: BigInt(r.pence) })));

describe("who may start a reading", () => {
  it("a person only their own, with a session", async () => {
    const { send, calls } = setup({});
    for (const body of [now, { ...now, action: "splits" }])
      for (const token of [null, "stranger", "service"])
        expect((await send(body, token)).status).toBe(401);
    expect(calls).toEqual([]);
  });
  it("the night needs nothing secret: only the id of a job, and a session changes nothing", async () => {
    const { send, calls } = setup({ fin_link_claim: null });
    for (const body of [{ action: "nightly" }, { ...night, job: "1 or 1=1" }])
      expect((await send(body)).status).toBe(400);
    expect(calls).toEqual([]);
    for (const token of [null, "person"])
      expect(await send(night, token)).toEqual({ status: 200, body: { skipped: true } });
    for (const [who, name, args] of calls) {
      expect([who, name]).toEqual(["service", "fin_link_claim"]);
      expect(args).toMatchObject({ p_job: JOB, p_link: null });
    }
  });
  it("a job that is wrong, used or old: nothing is asked of Xero and nothing is said", async () => {
    const { send, asked, log } = setup({ fin_link_claim: null });
    expect((await send({ ...night, link: LINK, org: ORG })).body).toEqual({ skipped: true });
    expect(asked).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });
  it("is answered at once and read afterwards", async () => {
    let work: Promise<unknown> | undefined;
    const { send, of } = setup({ fin_link_claim: claim() }, practiceTransport, {
      later: (w) => void (work = w),
    });
    expect(await send(night)).toEqual({ status: 202, body: { accepted: true } });
    await work;
    expect(of("fin_link_read_done")).toHaveLength(1);
  });
  it("says nothing of how it went to whoever called", async () => {
    const { send } = setup({ fin_link_claim: claim() }, async () => ({ status: 500, text: "" }));
    expect(await send(night)).toEqual({ status: 200, body: { done: true } });
    const broken = setup({});
    expect(await broken.send(night)).toEqual({ status: 200, body: { skipped: true } });
  });
});

describe("the night", () => {
  it("one job, one company: each month asked for, as the service role", async () => {
    const { send, calls, of } = setup({ fin_link_claim: claim() });
    expect((await send(night)).body).toEqual({ done: true });
    expect(new Set(calls.map(([who]) => who))).toEqual(new Set(["service"]));
    expect(of("fin_link_claim")).toHaveLength(1);
    const saved = of("fin_link_save_read");
    expect(saved.map((s) => s.p_month)).toEqual(["2026-12-01", "2026-11-01"]);
    expect(saved[1]).toMatchObject({ p_link: LINK, p_own_pence: "485165", p_problem: null });
    expect((saved[1].p_rows as ReadRow[])[0]).toEqual({
      id: "66666666-0000-4000-8000-000000000001",
      name: "Food sales",
      section: "income",
      option: null,
      pence: "922005",
    });
    expect(of("fin_link_read_done")).toEqual([
      { p_link: LINK, p_worker: of("fin_link_claim")[0].p_worker, p_problem: null },
    ]);
  });
  it("a split: its own net profit is asked for without it, and archived options are known", async () => {
    const { send, of, asked } = setup({
      fin_link_claim: once(claim({ split: DEPARTMENT, months: ["2026-11"] })),
    });
    expect((await send(night)).body).toEqual({ done: true });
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
    // the category is there, and an option that belongs to a property was merged into another
    const merged = setup({
      fin_link_claim: once(claim({ split: DEPARTMENT, options: ["merged-away"] })),
    });
    await merged.send(night);
    const euro = setup({ fin_link_claim: once(claim()), fin_link_take_key: ready(DUBLIN) });
    await euro.send(night);
    for (const [s, why] of [
      [gone, "split_gone"],
      [merged, "split_gone"],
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
    expect((await send(night)).body).toEqual({ done: true });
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
      expect((await send(night)).body).toEqual({ done: true });
      expect(of("fin_link_save_read")).toHaveLength(1);
      expect(of("fin_link_read_done")[0].p_problem).toBe(why);
      expect(JSON.stringify(log.mock.calls)).not.toMatch(/SECRET|Food|4851|485165/);
    }
  });
  it("a sign-in that is over: said, and no month is asked for", async () => {
    const { send, of, asked } = setup({
      fin_link_claim: claim(),
      fin_link_take_key: [{ state: "sign_in_again", key: null, external_id: B }],
    });
    await send(night);
    expect(of("fin_link_read_done").map((d) => d.p_problem)).toEqual(["sign_in_again"]);
    expect(asked).not.toHaveBeenCalled();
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
  it('ended, switched off or split anew while it was read: no more calls, and never "read"', async () => {
    const { send, of, asked } = setup({
      fin_link_claim: once(claim()),
      fin_link_save_read: "gone",
    });
    await send(night);
    expect(of("fin_link_save_read")).toHaveLength(1);
    expect(asked.mock.calls.filter(([c]) => c.url.includes("ProfitAndLoss"))).toHaveLength(1);
    expect(of("fin_link_read_done")[0].p_problem).toBe("stopped");
  });
  it("no month is left of a reading that took several tries: it is read", async () => {
    const { send, of } = setup({ fin_link_claim: once(claim({ months: [] })) });
    await send(night);
    expect(of("fin_link_save_read")).toEqual([]);
    expect(of("fin_link_read_done")[0].p_problem).toBeNull();
  });
  it("Taventra Hub's own id is missing: said, and the company is let go", async () => {
    const s = setup({ fin_link_claim: once(claim({ provider: "quickbooks" })) });
    await s.send(night);
    expect(s.of("fin_link_read_done")[0].p_problem).toBe("not_set_up");
  });
  it("stops in time", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const { send, of } = setup({
        fin_link_claim: claim({ months: ["2026-12", "2026-11", "2026-10"] }),
        fin_link_save_read: () => {
          vi.setSystemTime(Date.now() + 70_000);
          return "changed";
        },
      });
      await send(night);
      expect(of("fin_link_save_read")).toHaveLength(2);
      expect(of("fin_link_read_done")[0].p_problem).toBe("busy");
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

describe("bank balances and bills kept there", () => {
  const LONG = "2020-01-01";
  const money = claim({ bank_day: "2027-01-03", bills_from: LONG, paid_from: LONG });
  const withStatus =
    (part: string, status: number): Transport =>
    async (q) =>
      q.url.includes(part) ? { status, text: "{}" } : practiceTransport(q);

  it("only what the database asks for", async () => {
    const { send, calls, asked } = setup({ fin_link_claim: claim() });
    await send(night);
    expect(calls.map(([, n]) => n).filter((n) => /save_(bank|bills)/.test(n))).toEqual([]);
    expect(asked.mock.calls.filter(([q]) => /Invoices|BankSummary/.test(q.url))).toEqual([]);
  });
  it("before the months, as the service role, with pence as text", async () => {
    const { send, calls, of } = setup({ fin_link_claim: money });
    await send(night);
    expect(calls.map(([, n]) => n).filter((n) => n.startsWith("fin_link_save"))).toEqual([
      "fin_link_save_bills",
      "fin_link_save_bank",
      "fin_link_save_read",
      "fin_link_save_read",
    ]);
    const worker = of("fin_link_claim")[0].p_worker;
    expect(of("fin_link_save_bank")).toEqual([
      {
        p_link: LINK,
        p_worker: worker,
        p_day: "2027-01-03",
        p_accounts: [
          expect.objectContaining({ name: "Business current account", pence: "4151075" }),
          expect.objectContaining({ name: "Savings account", pence: "1500000" }),
        ],
        p_problem: null,
      },
    ]);
    const [saved] = of("fin_link_save_bills");
    expect(saved).toMatchObject({ p_link: LINK, p_worker: worker, p_skipped: 0, p_problem: null });
    expect((saved.p_bills as object[])[1]).toEqual({
      id: "88888888-0000-4000-8000-000000000002",
      supplier: "Practice Butcher",
      number: "1042",
      bill_date: expect.stringMatching(/^\d{4}-\d\d-\d\d$/),
      due_date: expect.stringMatching(/^\d{4}-\d\d-\d\d$/),
      total_pence: "126000",
      vat_pence: "0",
      owed_pence: "86000",
      paid_pence: "40000",
      lines: [{ account: "66666666-0000-4000-8000-000000000004", pence: "126000" }],
      payments: [{ on: expect.any(String), pence: "40000" }],
    });
    expect(of("fin_link_read_done")[0].p_problem).toBeNull();
  });
  it("also when a person reads now", async () => {
    const { send, of } = setup({ fin_link_read_now: null, fin_link_claim: money });
    expect((await send(now, "person")).body).toEqual({ read: true });
    expect(of("fin_link_save_bank")).toHaveLength(1);
  });
  it("one that can't be read or may not be asked is told, and the rest is read", async () => {
    for (const [part, status, name, problem] of [
      ["/Invoices", 403, "fin_link_save_bills", "permission"],
      ["/BankSummary", 403, "fin_link_save_bank", "permission"],
      ["/Invoices", 200, "fin_link_save_bills", "unreadable"],
      ["/Accounts", 200, "fin_link_save_bank", "unreadable"],
    ] as const) {
      const { send, of } = setup({ fin_link_claim: money }, withStatus(part, status));
      await send(night);
      expect(of(name)).toHaveLength(1);
      expect(of(name)[0]).toMatchObject({ p_problem: problem });
      expect(of(name)[0].p_bills ?? of(name)[0].p_accounts ?? null).toBeNull();
      expect(of("fin_link_save_read")).toHaveLength(2);
      expect(of("fin_link_read_done")[0].p_problem).toBeNull();
    }
  });
  it("Xero is down or too busy: it stops and comes back later, and nothing is overwritten", async () => {
    for (const [status, problem] of [
      [500, "failed"],
      [429, "busy"],
    ] as const) {
      const { send, of } = setup({ fin_link_claim: money }, withStatus("/Invoices", status));
      await send(night);
      expect(of("fin_link_save_bills")).toEqual([]);
      expect(of("fin_link_read_done")[0].p_problem).toBe(problem);
    }
  });
  it("switched off in between: no more calls", async () => {
    const { send, of, asked } = setup({ fin_link_claim: money, fin_link_save_bills: "gone" });
    await send(night);
    expect(of("fin_link_save_bank")).toEqual([]);
    expect(asked.mock.calls.filter(([q]) => /Reports/.test(q.url))).toEqual([]);
    expect(of("fin_link_read_done")[0].p_problem).toBe("stopped");
  });
});
