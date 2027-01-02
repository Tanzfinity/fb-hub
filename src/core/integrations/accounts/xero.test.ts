// X1–X7 of Finance Part 5, task 2, and the exchange of keys. No network: every answer is written here or in fixtures/.
import { describe, expect, it, vi } from "vitest";
import { IntegrationError } from "../errors.ts";
import type { Transport } from "../types.ts";
import bankAccounts from "./fixtures/bank-accounts.json";
import bankSummary from "./fixtures/bank-summary.json";
import billsFile from "./fixtures/bills.json";
import profitAndLoss from "./fixtures/profit-and-loss.json";
import splitReport from "./fixtures/profit-and-loss-split.json";
import { createMockXero, practiceTransport } from "./mock-xero.ts";
import {
  BUILT,
  FIRST_OPTIONS,
  netProfit,
  packKeys,
  penceFromText,
  scopesFor,
  unpackKeys,
  type Keys,
} from "./provider.ts";
import { LinkEnded, withKeys, type KeyStore, type Taken } from "./session.ts";
import { createXero, readProfitAndLoss, XERO_SIGN_IN } from "./xero.ts";

const KEYS: Keys = {
  access: "ACCESS-SECRET",
  refresh: "REFRESH-SECRET",
  expiresAt: "2027-01-01T10:30:00.000Z",
};
const NOW = Date.parse("2027-01-01T10:00:00Z");
const B = "11111111-0000-4000-8000-000000000001";
const RETURN = "https://hub.example/api/finance/accounts/return";

type Answer = { status: number; text?: string; headers?: Record<string, string> };
function setup(answers: Answer[] | Transport, more: { mostWait?: number } = {}) {
  const transport = vi.fn<Transport>(
    typeof answers === "function"
      ? answers
      : async () => {
          const a = answers.shift();
          if (!a) throw new Error("one call too many");
          return { text: "", ...a };
        },
  );
  const sleep = vi.fn(async () => {});
  const xero = createXero({
    transport,
    clientId: "CLIENT",
    clientSecret: "CLIENT-SECRET",
    returnUrl: RETURN,
    now: () => NOW,
    sleep,
    ...more,
  });
  return { xero, transport, sleep };
}
const json = (body: unknown): Answer => ({ status: 200, text: JSON.stringify(body) });
async function failure(work: Promise<unknown>): Promise<IntegrationError> {
  const e = await work.then(
    () => null,
    (x) => x,
  );
  expect(e).toBeInstanceOf(IntegrationError);
  return e;
}

describe("signing in", () => {
  it("X1 asks only for what is switched on", () => {
    const { xero } = setup([]);
    const scope = (o = FIRST_OPTIONS) =>
      new URL(xero.signInUrl("s t", scopesFor(o))).searchParams.get("scope")!.split(" ");
    const always = [
      "offline_access",
      "accounting.settings.read",
      "accounting.reports.profitandloss.read",
    ];
    expect(scope()).toEqual(always);
    expect(scope({ ...FIRST_OPTIONS, reads_bank: true })).toEqual([
      ...always,
      "accounting.reports.banksummary.read",
    ]);
    expect(scope({ ...FIRST_OPTIONS, bills_in: "provider" })).toEqual([
      ...always,
      "accounting.invoices.read",
      "accounting.contacts.read",
    ]);
    expect(scope({ ...FIRST_OPTIONS, can_send: true })).toEqual([
      ...always,
      "accounting.invoices",
      "accounting.contacts",
      "accounting.attachments",
    ]);
    const url = new URL(xero.signInUrl("s t", always));
    expect(url.origin + url.pathname).toBe(XERO_SIGN_IN);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      response_type: "code",
      client_id: "CLIENT",
      redirect_uri: RETURN,
      state: "s t",
    });
    expect(url.href).not.toContain("CLIENT-SECRET");
  });

  it("gives the code once, with the same return address, and knows when the key ends", async () => {
    const { xero, transport } = setup([
      json({ access_token: "a", refresh_token: "r", expires_in: 1800, token_type: "Bearer" }),
    ]);
    expect(await xero.exchange("the code")).toEqual({
      access: "a",
      refresh: "r",
      expiresAt: "2027-01-01T10:30:00.000Z",
    });
    const sent = transport.mock.calls[0][0];
    expect(sent.url).toBe("https://identity.xero.com/connect/token");
    expect(Object.fromEntries(new URLSearchParams(sent.body))).toEqual({
      grant_type: "authorization_code",
      code: "the code",
      redirect_uri: RETURN,
    });
    expect(atob(sent.headers.Authorization.replace("Basic ", ""))).toBe("CLIENT:CLIENT-SECRET");
  });

  it("tells a dead sign-in from a fault of our own set-up", async () => {
    for (const [answer, code] of [
      [{ status: 400, text: '{"error":"invalid_grant"}' }, "auth"],
      [{ status: 400, text: '{"error":"invalid_client"}' }, "config"],
      [{ status: 401, text: "" }, "config"],
      [{ status: 503, text: "" }, "fault"],
      [json({ access_token: "a", expires_in: 1800 }), "validation"],
      [json({ access_token: "a", refresh_token: "r" }), "validation"],
    ] as const)
      expect((await failure(setup([answer]).xero.renew(KEYS))).code).toBe(code);
  });
});

describe("organisations", () => {
  it("lists those that are joined, without an accountant's practice, with currency and lock date", async () => {
    const { xero, transport } = setup(practiceTransport);
    expect(await xero.organisations(KEYS)).toEqual([
      { id: B, name: "Practice Brasserie Ltd", currency: "GBP", lockedTo: "2026-08-31" },
      expect.objectContaining({ name: "Practice House Ltd", lockedTo: null }),
      expect.objectContaining({ name: "Practice Dublin Ltd", currency: "EUR" }),
    ]);
    expect(transport.mock.calls.map(([c]) => c.headers["xero-tenant-id"])[1]).toBe(B);
  });
  it("one that this person may not open any more is left out, and so is the last one", async () => {
    const closed =
      (ids: string[]): Transport =>
      async (r) =>
        ids.includes(r.headers["xero-tenant-id"])
          ? { status: 403, text: "" }
          : practiceTransport(r);
    const all = (await setup(practiceTransport).xero.organisations(KEYS)).map((o) => o.id);
    const some = await setup(closed([B])).xero.organisations(KEYS);
    expect(some.map((o) => o.id)).toEqual(all.slice(1));
    expect(await setup(closed(all)).xero.organisations(KEYS)).toEqual([]);
  });
  it("one that is no longer joined is null, and is not asked for", async () => {
    const { xero, transport } = setup(practiceTransport);
    expect(await xero.organisation(KEYS, "somebody-else")).toBeNull();
    expect(transport).toHaveBeenCalledTimes(1);
  });
  it("one that Xero lists and refuses is null too; any other fault is a fault", async () => {
    const answer = (status: number) =>
      setup(async (r) =>
        r.headers["xero-tenant-id"] ? { status, text: "" } : practiceTransport(r),
      ).xero.organisation(KEYS, B);
    expect(await answer(403)).toBeNull();
    for (const [status, code] of [
      [401, "auth"],
      [404, "validation"],
      [500, "fault"],
    ] as const)
      expect((await failure(answer(status))).code).toBe(code);
  });
  it("the splits leave out what is archived", async () => {
    const [d] = await setup(practiceTransport).xero.splits(KEYS, B);
    expect(d.options.map((o) => o.name)).toEqual(["Restaurant", "Rooms"]);
  });
  it("disconnects this organisation only, and is content when it is gone already", async () => {
    const { xero, transport } = setup(practiceTransport);
    await xero.disconnect(KEYS, B);
    expect(transport.mock.calls.map(([c]) => `${c.method} ${c.url}`)).toEqual([
      "GET https://api.xero.com/connections",
      "DELETE https://api.xero.com/connections/22222222-0000-4000-8000-000000000001",
    ]);
    transport.mockClear();
    await xero.disconnect(KEYS, "gone");
    expect(transport).toHaveBeenCalledTimes(1);
  });
});

describe("X2 profit and loss", () => {
  it("gives each account once and adds up to Xero's own net profit", async () => {
    const { xero, transport } = setup(practiceTransport);
    const rows = await xero.profitAndLoss(KEYS, B, "2026-11");
    expect(rows.map((r) => [r.name, r.section, r.pence])).toEqual([
      ["Food sales", "income", BigInt("922005")],
      ["Drinks sales", "income", BigInt("118040")],
      ["Discounts given", "income", BigInt("-8525")],
      ["Food bought", "cost_of_sales", BigInt("305010")],
      ["Realised Currency Gains", "other_income", BigInt("1210")],
      ["Wages", "expenses", BigInt("210000")],
      ["Cleaning", "expenses", BigInt("34055")],
      ["Bank charges", "expenses", BigInt("-1500")],
    ]);
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
    expect(netProfit(rows)).toBe(BigInt("485165"));
    const q = new URL(transport.mock.calls[0][0].url).searchParams;
    expect(Object.fromEntries(q)).toEqual({
      fromDate: "2026-11-01",
      toDate: "2026-11-30",
      standardLayout: "true",
    });
  });
  it("asks for the last day of a leap February", async () => {
    const { xero, transport } = setup(practiceTransport);
    await xero.profitAndLoss(KEYS, B, "2028-02");
    expect(transport.mock.calls[0][0].url).toContain("toDate=2028-02-29");
  });

  const split = {
    id: "c",
    name: "Department",
    options: [
      { id: "res", name: "Restaurant" },
      { id: "roo", name: "Rooms" },
    ],
  };
  it("with a split, what has no department stays and the parts add up to the total", () => {
    const rows = readProfitAndLoss(splitReport.answer, split);
    expect(rows.filter((r) => r.name === "Wages").map((r) => [r.option, r.pence])).toEqual([
      ["res", BigInt("210000")],
      ["roo", BigInt("150000")],
      [null, BigInt("-1000")],
    ]);
    expect(netProfit(rows)).toBe(BigInt("963005"));
  });
  it("a split whose columns or parts don't fit is an error", () => {
    expect(() => readProfitAndLoss(splitReport.answer, { ...split, options: [] })).toThrow();
    const text = JSON.stringify(splitReport.answer).replaceAll('"9220.05"', '"9220.06"');
    expect(() => readProfitAndLoss(JSON.parse(text), split)).toThrow();
  });
  it("a month without accounts is empty, never nought", () => {
    const empty = structuredClone(profitAndLoss.answer) as { Reports: { Rows: unknown[] }[] };
    empty.Reports[0].Rows = [empty.Reports[0].Rows[0]];
    expect(readProfitAndLoss(empty)).toEqual([]);
  });
});

describe("X3 too many calls", () => {
  const busy = (problem: string, wait: string): Answer => ({
    status: 429,
    headers: { "retry-after": wait, "x-rate-limit-problem": problem },
  });
  it("waits as long as Xero says and goes on", async () => {
    const { xero, sleep } = setup([busy("minute", "24"), json([])]);
    expect(await xero.organisations(KEYS)).toEqual([]);
    expect(sleep).toHaveBeenCalledExactlyOnceWith(24_000);
  });
  it("gives up at once when the day's calls are used up, or the wait is too long", async () => {
    for (const answer of [busy("day", "5"), busy("minute", "31"), { status: 429 }]) {
      const { xero, sleep, transport } = setup([answer]);
      expect((await failure(xero.organisations(KEYS))).code).toBe("rate_limited");
      expect(sleep).not.toHaveBeenCalled();
      expect(transport).toHaveBeenCalledTimes(1);
    }
  });
  it("gives up after the third", async () => {
    const { xero } = setup([busy("minute", "1"), busy("minute", "1"), busy("minute", "1")]);
    expect((await failure(xero.organisations(KEYS))).code).toBe("rate_limited");
  });
});

describe("X4 the key of a link", () => {
  const raw = packKeys(KEYS);
  const fresh = { access_token: "a2", refresh_token: "r2", expires_in: 1800 };
  function store(taken: (Partial<Taken> & { state: Taken["state"] })[], keeps = true) {
    return {
      take: vi.fn<KeyStore["take"]>(async () => {
        const t = taken.shift();
        return t ? { key: null, external_id: B, ...t } : null;
      }),
      keep: vi.fn<KeyStore["keep"]>(async () => keeps),
      lost: vi.fn<KeyStore["lost"]>(async () => {}),
    };
  }
  const refused = async () => {
    throw new IntegrationError("auth", "x");
  };

  it("uses a good key as it is", async () => {
    const s = store([{ state: "ready", key: raw }]);
    expect(await withKeys(setup([]).xero, s, async (k, org) => [k.access, org])).toEqual([
      "ACCESS-SECRET",
      B,
    ]);
    expect(s.keep).not.toHaveBeenCalled();
  });
  it("renews when asked, keeps the new one before any work", async () => {
    const s = store([{ state: "renew", key: raw }]);
    const work = vi.fn(async (k: Keys) => {
      expect(s.keep).toHaveBeenCalledTimes(1);
      return k.access;
    });
    expect(await withKeys(setup([json(fresh)]).xero, s, work)).toBe("a2");
    expect(unpackKeys(s.keep.mock.calls[0][0]).refresh).toBe("r2");
  });
  it('a refused key is renewed once, then it is "sign in again"', async () => {
    const s = store([
      { state: "ready", key: raw },
      { state: "ready", key: raw },
      { state: "renew", key: raw },
    ]);
    const work = vi.fn(refused);
    const e = await withKeys(setup([json(fresh)]).xero, s, work).catch((x) => x);
    expect(e).toBeInstanceOf(LinkEnded);
    expect(e.why).toBe("sign_in_again");
    expect(work).toHaveBeenCalledTimes(2);
    expect(s.take.mock.calls.map(([r]) => r)).toEqual([false, false, true]);
    expect(unpackKeys(s.lost.mock.calls[0][0]!).access).toBe("a2");
  });
  it("a key that another worker has renewed meanwhile is used, not renewed again", async () => {
    const other = packKeys({ ...KEYS, access: "OTHER" });
    const s = store([
      { state: "ready", key: raw },
      { state: "ready", key: other },
    ]);
    const work = async (k: Keys) => (k.access === "OTHER" ? "done" : refused());
    expect(await withKeys(setup([]).xero, s, work)).toBe("done");
  });
  it('a dead renewal key is "sign in again"; a fault of Xero is not', async () => {
    const dead = store([{ state: "renew", key: raw }]);
    const e = await withKeys(
      setup([{ status: 400, text: '{"error":"invalid_grant"}' }]).xero,
      dead,
      refused,
    ).catch((x) => x);
    expect(e.why).toBe("sign_in_again");
    expect(dead.lost).toHaveBeenCalledExactlyOnceWith(raw);
    const down = store([{ state: "renew", key: raw }]);
    expect((await failure(withKeys(setup([{ status: 500 }]).xero, down, refused))).code).toBe(
      "fault",
    );
    expect(down.lost).not.toHaveBeenCalled();
  });
  it("tries three times to keep a new key, because the old one is soon dead", async () => {
    const sleep = vi.fn(async () => {});
    const s = store([{ state: "renew", key: raw }]);
    s.keep.mockRejectedValueOnce(new Error("blip")).mockRejectedValueOnce(new Error("blip"));
    expect(await withKeys(setup([json(fresh)]).xero, s, async (k) => k.access, sleep)).toBe("a2");
    expect(s.keep).toHaveBeenCalledTimes(3);
    expect(new Set(s.keep.mock.calls.map(([k]) => k)).size).toBe(1);
    expect(sleep).toHaveBeenCalledTimes(2);
    const down = store([{ state: "renew", key: raw }]);
    down.keep.mockRejectedValue(new Error("down"));
    const work = vi.fn(async () => 1);
    await expect(withKeys(setup([json(fresh)]).xero, down, work, sleep)).rejects.toThrow("down");
    expect(down.keep).toHaveBeenCalledTimes(3);
    expect(work).not.toHaveBeenCalled();
  });
  it("overtaken by another worker, it goes on with that one's key", async () => {
    const other = packKeys({ ...KEYS, access: "OTHER" });
    const s = store(
      [
        { state: "renew", key: raw },
        { state: "ready", key: other },
      ],
      false,
    );
    expect(await withKeys(setup([json(fresh)]).xero, s, async (k) => k.access)).toBe("OTHER");
    // never for ever: each try takes a new key from Xero
    const always = store(
      Array.from({ length: 9 }, () => ({ state: "renew" as const, key: raw })),
      false,
    );
    const { xero, transport } = setup(Array.from({ length: 9 }, () => json(fresh)));
    expect((await failure(withKeys(xero, always, async () => 1))).code).toBe("timeout");
    expect(transport).toHaveBeenCalledTimes(2);
  });
  it("waits for the worker that renews, and gives up in the end", async () => {
    const sleep = vi.fn(async () => {});
    const s = store([{ state: "wait" }, { state: "ready", key: raw }]);
    expect(await withKeys(setup([]).xero, s, async () => 1, sleep)).toBe(1);
    expect(sleep).toHaveBeenCalledTimes(1);
    const never = store(Array.from({ length: 10 }, () => ({ state: "wait" as const })));
    expect((await failure(withKeys(setup([]).xero, never, async () => 1, sleep))).code).toBe(
      "timeout",
    );
  });
  it("does nothing when it is off, ended, or ends while Xero answers", async () => {
    const work = vi.fn(async () => 1);
    for (const s of [
      store([{ state: "off" }]),
      store([]),
      store([{ state: "sign_in_again" }]),
      store([{ state: "renew", key: raw }], false),
    ])
      await expect(withKeys(setup([json(fresh)]).xero, s, work)).rejects.toBeInstanceOf(LinkEnded);
    expect(work).not.toHaveBeenCalled();
  });
});

describe("X5 and X6 an answer that is not as expected", () => {
  const report = JSON.stringify(profitAndLoss.answer);
  const changed: [string, string][] = [
    ["another kind of answer", '{"Reports":[]}'],
    ["no list", '{"Status":"OK"}'],
    ["a web page", "<html>ACCESS-SECRET</html>"],
    ["a new kind of row", report.replace('"SummaryRow"', '"Surprise"')],
    ["an unknown heading", report.replace('"Less Cost of Sales"', '"Something 9220.05"')],
    [
      "an account twice",
      report.replace("000000000002", "000000000001").replace("000000000002", "000000000001"),
    ],
    ["a sum that is not its net profit", report.replaceAll('"4851.65"', '"4851.66"')],
    ["no net profit", report.replace('"Net Profit"', '"Gross Profit"')],
    ["a blank amount", report.replace('"9220.05"', '""')],
    ["an amount that is a number", report.replace('"9220.05"', "9220.05")],
    ["a tenth of a penny", report.replace('"9220.05"', '"9220.055"')],
    ["an account without a name", report.replace('"Food sales"', '""')],
  ];
  it.each(changed)("%s is an error that names the part and nothing else", async (_, text) => {
    const e = await failure(setup([{ status: 200, text }]).xero.profitAndLoss(KEYS, B, "2026-11"));
    expect(e.code).toBe("validation");
    expect(e.detail).toBeTruthy();
    expect(`${e.detail} ${e.message} ${e.stack}`).not.toMatch(/SECRET|9220|4851|Food/);
  });
  it("no error carries a key, whatever Xero answers", async () => {
    for (const status of [400, 401, 403, 404, 500]) {
      const text = `ACCESS-SECRET REFRESH-SECRET 9220.05`;
      const { xero } = setup(async () => ({ status, text }));
      for (const work of [
        xero.renew(KEYS),
        xero.exchange("CODE-SECRET"),
        xero.organisations(KEYS),
        xero.disconnect(KEYS, B),
        xero.splits(KEYS, B),
      ]) {
        const e = await failure(work);
        expect(JSON.stringify(e) + e.message + e.stack).not.toMatch(/SECRET|9220/);
      }
    }
    expect(() => unpackKeys('{"access":"ACCESS-SECRET"}')).toThrow(/^config$/);
  });
});

describe("X7 whole pence from text", () => {
  it.each([
    ["9220.05", BigInt("922005")],
    ["-6250.09", BigInt("-625009")],
    ["1,234.5", BigInt("123450")],
    ["0", BigInt("0")],
    ["90071992547409.93", BigInt("9007199254740993")],
  ])("%s", (text, pence) => expect(penceFromText(text)).toBe(pence));
  it.each(["1,234.565", "0.001", "", " ", "1e3", "12,34.00", "£5", "(5.00)", "5.", null, 5])(
    "%s is refused",
    (text) => expect(() => penceFromText(text)).toThrow(IntegrationError),
  );
});

const A = (n: number) => `77777777-0000-4000-8000-${String(n).padStart(12, "0")}`;
describe("bank balances", () => {
  const two = (summary: unknown = bankSummary.answer, accounts: unknown = bankAccounts.answer) =>
    setup([json(accounts), json(summary)]);
  const text = JSON.stringify(bankSummary.answer);
  it("the end of one day, of every bank account in use; no credit card and nothing archived", async () => {
    const { xero, transport } = two();
    expect(await xero.bankBalances(KEYS, B, "2027-01-03")).toEqual([
      { id: A(1), name: "Business current account", pence: BigInt(4151075) },
      { id: A(2), name: "Savings account", pence: BigInt(1500000) },
    ]);
    const urls = transport.mock.calls.map(([r]) => decodeURIComponent(r.url));
    expect(urls[0]).toMatch(/\/Accounts\?where=Type=="BANK"$/);
    expect(urls[1]).toMatch(/\/Reports\/BankSummary\?fromDate=2027-01-03&toDate=2027-01-03$/);
    expect(transport.mock.calls[1][0].headers["xero-tenant-id"]).toBe(B);
  });
  it("an account that the report leaves out, or shows without an amount, has no balance: never nought", async () => {
    const without = structuredClone(bankSummary.answer);
    without.Reports[0].Rows[1].Rows!.splice(1, 1);
    expect((await two(without).xero.bankBalances(KEYS, B, "2027-01-03"))[1].pence).toBeNull();
    const blank = JSON.parse(text.replaceAll('"15000.00"', '""'));
    expect((await two(blank).xero.bankBalances(KEYS, B, "2027-01-03"))[1].pence).toBeNull();
    const nought = JSON.parse(text.replaceAll('"15000.00"', '"0.00"'));
    expect((await two(nought).xero.bankBalances(KEYS, B, "2027-01-03"))[1].pence).toBe(BigInt(0));
  });
  it("an account in another currency has no balance: its dollars are never taken for pounds", async () => {
    const accounts = structuredClone(bankAccounts.answer) as {
      Accounts: Record<string, unknown>[];
    };
    accounts.Accounts.find((a) => a.AccountID === A(2))!.CurrencyCode = "USD";
    const { xero } = setup([json(accounts), json(bankSummary.answer)]);
    const got = await xero.bankBalances(KEYS, B, "2027-01-03");
    expect(got.map((a) => a.pence)).toEqual([BigInt(4151075), null]);
  });
  it("overdrawn is below nought", async () => {
    const minus = JSON.parse(text.replace('"41510.75"', '"-2894.08"'));
    expect((await two(minus).xero.bankBalances(KEYS, B, "2027-01-03"))[0].pence).toBe(
      BigInt(-289408),
    );
  });
  it("no bank accounts: no report is asked for", async () => {
    const { xero, transport } = setup([json({ Accounts: [] })]);
    expect(await xero.bankBalances(KEYS, B, "2027-01-03")).toEqual([]);
    expect(transport).toHaveBeenCalledTimes(1);
  });
  it.each([
    ["another report", text.replaceAll("BankSummary", "Other")],
    ["no closing balance", text.replace("Closing Balance", "Something 41510")],
    ["two of them", text.replace("Opening Balance", "Closing Balance")],
    ["a tenth of a penny", text.replace("41510.75", "41510.755")],
    ["an account twice", text.replaceAll(A(2), A(1))],
  ])("%s is an error without what was in it", async (_, t) => {
    const e = await failure(
      setup([json(bankAccounts.answer), { status: 200, text: t }]).xero.bankBalances(
        KEYS,
        B,
        "2027-01-03",
      ),
    );
    expect(e.code).toBe("validation");
    expect(`${e.detail} ${e.stack}`).not.toMatch(/41510|Business|SECRET/);
  });
});

describe("bills kept there", () => {
  type Inv = Record<string, unknown>;
  const all = billsFile.answer.Invoices as Inv[];
  const open = all.filter((b) => b.Status === "AUTHORISED");
  const paid = all.filter((b) => b.Status === "PAID");
  const read = (o: Inv[], p: Inv[] = []) =>
    setup([json({ Invoices: o }), json({ Invoices: p })]).xero.bills(
      KEYS,
      B,
      "2026-12-01",
      "2026-07-01",
    );
  const change = (b: Inv, more: Inv): Inv => ({ ...b, ...more });

  it("asks for the open ones from the day, and for the paid ones of the last months", async () => {
    const old = { ...paid[0], InvoiceID: "older" };
    const { xero, transport } = setup([open, paid, [old]].map((i) => json({ Invoices: i })));
    const got = await xero.bills(KEYS, B, "2026-12-01", "2026-12-15");
    expect(got.skipped).toBe(0);
    expect(got.bills).toHaveLength(all.length + 1);
    const asked = transport.mock.calls.map(([r]) => new URL(r.url).searchParams);
    expect(asked.map((q) => [q.get("Statuses"), q.get("where"), q.get("page")])).toEqual([
      ["AUTHORISED", 'Type=="ACCPAY" AND Date>=DateTime(2026,12,01)', "1"],
      ["PAID", 'Type=="ACCPAY" AND Date>=DateTime(2026,12,15)', "1"],
      // an older bill that was paid since: its payment may be later than the balance
      ["PAID", 'Type=="ACCPAY" AND Date>=DateTime(2026,12,01) AND Date<DateTime(2026,12,15)', "1"],
    ]);
    const since = transport.mock.calls.map(([r]) => r.headers["If-Modified-Since"]);
    expect(since).toEqual([undefined, undefined, "2026-12-15T00:00:00"]);
    // a bill that changes while the pages are read keeps its place, so none is passed over
    expect(asked.map((q) => q.get("order"))).toEqual(["InvoiceID", "InvoiceID", "InvoiceID"]);
  });
  it("a bill: whole pence, its net lines by account, what is paid with its day", async () => {
    const { bills } = await read(open);
    expect(bills[1]).toEqual({
      id: "88888888-0000-4000-8000-000000000002",
      supplier: "Practice Butcher",
      number: "1042",
      billDate: "2026-12-18",
      dueDate: "2027-01-11",
      total: BigInt(126000),
      vat: BigInt(0),
      owed: BigInt(86000),
      paid: BigInt(40000),
      lines: [{ account: "66666666-0000-4000-8000-000000000004", pence: BigInt(126000) }],
      payments: [{ on: "2026-12-30", pence: BigInt(40000) }],
    });
    expect(bills[2]).toMatchObject({ total: BigInt(40800), vat: BigInt(6800) });
  });
  it("prices that hold the VAT are taken without it; numbers can be text", async () => {
    const line = { LineAmount: "408.00", TaxAmount: "68.00", AccountId: "x" };
    const { bills } = await read([
      change(open[2], { LineAmountTypes: "Inclusive", LineItems: [line], Total: "408.00" }),
    ]);
    expect(bills[0].lines).toEqual([{ account: "x", pence: BigInt(34000) }]);
  });
  it("a payment without a day is left to the database: the sum says it", async () => {
    const { bills } = await read([change(open[1], { Payments: [{ Amount: 400 }] })]);
    expect(bills[0]).toMatchObject({ paid: BigInt(40000), payments: [] });
  });
  it("one that can't be used is left out and counted, and never stops the others", async () => {
    const odd: Inv[] = [
      change(open[0], { DateString: undefined, Date: undefined }),
      change(open[0], { CurrencyCode: "EUR" }),
      change(open[0], { Contact: {} }),
      change(open[0], { AmountDue: 1.005 }),
      change(open[0], { InvoiceID: "" }),
    ];
    const { bills, skipped } = await read([...odd, open[1]]);
    expect([bills.length, skipped]).toEqual([1, odd.length]);
    expect((await read([change(open[0], { Total: 0, AmountDue: 0 })])).skipped).toBe(0);
  });
  it("no due date is no due date; no lines are no lines", async () => {
    const { bills } = await read([
      change(open[0], { DueDateString: undefined, DueDate: undefined, LineItems: undefined }),
    ]);
    expect(bills[0]).toMatchObject({ dueDate: null, lines: [] });
  });
  it("paid between the two questions: once, and paid", async () => {
    const { bills } = await read(
      [open[0]],
      [change(open[0], { Status: "PAID", AmountDue: 0, AmountPaid: 812.4 })],
    );
    expect(bills.map((b) => b.owed)).toEqual([BigInt(0)]);
  });
  it("goes on to the next page, and stops where there is no more", async () => {
    const page = (n: number, from: number) =>
      json({
        Invoices: Array.from({ length: n }, (_, i) =>
          change(open[0], { InvoiceID: `id-${from + i}` }),
        ),
      });
    const { xero, transport } = setup([page(500, 0), page(3, 500), page(0, 0)]);
    expect((await xero.bills(KEYS, B, "2026-12-01", "2026-12-01")).bills).toHaveLength(503);
    expect(transport.mock.calls.map(([r]) => new URL(r.url).searchParams.get("page"))).toEqual([
      "1",
      "2",
      "1",
    ]);
  });
  it("a sales invoice, a draft or something else in the answer is an error without its content", async () => {
    for (const more of [{ Type: "ACCREC" }, { Status: "DRAFT" }]) {
      const e = await failure(read([change(open[0], more)]));
      expect(e.code).toBe("validation");
      expect(`${e.detail} ${e.stack}`).not.toMatch(/Greengrocer|812/);
    }
    for (const text of ["{}", "<html>", '{"Invoices":{}}'])
      expect(
        (
          await failure(
            setup([{ status: 200, text }]).xero.bills(KEYS, B, "2026-12-01", "2026-12-01"),
          )
        ).code,
      ).toBe("validation");
  });
  it("without the permission it says so", async () => {
    const e = await failure(
      setup([{ status: 403 }]).xero.bills(KEYS, B, "2026-12-01", "2026-12-01"),
    );
    expect(e.code).toBe("config");
  });
});

describe("the practice Xero", () => {
  const mock = createMockXero("https://hub.example/practice");
  it("signs in on our own page, has no key and answers like the real one", async () => {
    expect(mock.key).toBe("mock_xero");
    expect(mock.signInUrl("a&b", [])).toBe("https://hub.example/practice?state=a%26b");
    await expect(mock.exchange("else")).rejects.toThrow("auth");
    const keys = await mock.exchange("practice");
    expect(keys).toEqual({ access: "", refresh: "", expiresAt: "" });
    expect(await mock.organisations(keys)).toHaveLength(3);
    await mock.disconnect(keys, B);
    // its days move with today, so that there is always something to pay
    expect(await mock.bankBalances(keys, B, "2027-01-03")).toHaveLength(2);
    const long = "2020-01-01";
    const { bills } = await mock.bills(keys, B, long, long);
    expect(bills).toHaveLength(billsFile.answer.Invoices.length);
    const today = new Date().toISOString().slice(0, 10);
    expect(bills.some((b) => b.owed > 0 && b.dueDate! > today)).toBe(true);
    expect(bills.some((b) => b.owed > 0 && b.dueDate! < today)).toBe(true);
    expect((await mock.bills(keys, B, today, today)).bills.length).toBeLessThan(3);
    // paid ones from before the last months come by the third question, each once
    const split = await mock.bills(keys, B, long, today);
    expect(new Set(split.bills.map((b) => b.id)).size).toBe(bills.length);
  });
  it("says what works so far; sending bills comes later", () =>
    expect(BUILT).toEqual(["connect", "figures", "bank", "bills"]));
});
