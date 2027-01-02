// Tasks 7 and 8 of Finance Part 5 on the side of the Edge Function: what is asked before a bill is sent, what is told to the
// database when it went, was refused or got no answer, and what comes back. The database's own rules are in
// supabase/tests/fin_link_sends_test.sql; what a draft is made of is in src/core/integrations/accounts/send.test.ts.
import { describe, expect, it, vi } from "vitest";
import { practiceTransport } from "../../../../src/core/integrations/accounts/mock-xero.ts";
import { packKeys } from "../../../../src/core/integrations/accounts/provider.ts";
import type { Transport } from "../../../../src/core/integrations/types.ts";
import { handleAccounts, type Deps } from "./handler.ts";

const ORG = "00000000-0000-4000-8000-00000000000a";
const LINK = "00000000-0000-4000-8000-00000000000c";
const JOB = "00000000-0000-4000-8000-00000000000e";
const BILL = "00000000-0000-4000-8000-0000000000b1";
const SEND = "00000000-0000-4000-8000-0000000000f1";
const TENANT = "11111111-0000-4000-8000-000000000001";
const FOOD = "66666666-0000-4000-8000-000000000004";
const KEY = packKeys({ access: "ACCESS", refresh: "REFRESH", expiresAt: "2027-01-01T10:30:00Z" });
const MARK = "TH-ABCDEF012345";

const task = (more: object = {}) => ({
  kind: "send",
  send: SEND,
  bill: BILL,
  mark: MARK,
  credit: false,
  capital: false,
  supplier: "Brand New Fishmonger",
  number: "BNF-1",
  bill_date: "2026-12-10",
  due_date: "2027-01-10",
  net: "10000",
  vat: "2000",
  also: null,
  known_supplier: null,
  accounts: { sure: [FOOD], maybe: [] },
  account: null,
  split: null,
  whole: true,
  options: [],
  option: null,
  mixed_vat: false,
  not_same: [],
  no_vat: {},
  ...more,
});
const file = (more: object = {}) => ({
  kind: "photo",
  send: SEND,
  external_id: "made-1",
  credit: false,
  path: "org/person/a.jpg",
  n: 1,
  ...more,
});

/** A Xero with a memory: a PUT is kept and found again. what: how a PUT goes. */
function xero(what: "ok" | "lost" | "down" | 400 | 401 | 403 | 409 | 429 | "dearer" = "ok") {
  const made: Record<string, unknown>[] = [];
  const files: string[] = [];
  const answer = (many: string, list: unknown[]) => ({
    status: 200,
    text: JSON.stringify({ [many]: list }),
  });
  const transport = vi.fn<Transport>(async (q) => {
    const url = new URL(q.url);
    const many = /\/(Invoices|CreditNotes)(\/|$)/.exec(url.pathname)?.[1];
    if (!many || /Attachments/.test(url.pathname)) {
      if (many) files.push(decodeURIComponent(url.pathname.split("/").at(-1)!));
      return many ? { status: 200, text: "{}" } : practiceTransport(q);
    }
    const id = url.pathname.split("/").at(-1)!;
    if (q.method === "PUT") {
      if (what === "down") throw new TypeError("no network");
      if (typeof what === "number") return { status: what, text: "{}" };
      const draft = JSON.parse(q.body as string)[many][0];
      const lines = draft.LineItems as { TaxType: string; UnitAmount: string | number }[];
      const pence = (l: { UnitAmount: string | number }) => Math.round(Number(l.UnitAmount) * 100);
      const net = lines.reduce((n, l) => n + pence(l), 0);
      const tax = lines.reduce((n, l) => n + (l.TaxType === "INPUT2" ? pence(l) / 5 : 0), 0);
      const total = (net + tax + (what === "dearer" ? 1 : 0)) / 100;
      const kept = {
        ...draft,
        LineItems: lines.map((l) => ({ ...l, AccountID: FOOD })),
        [many === "Invoices" ? "InvoiceID" : "CreditNoteID"]: `made-${made.length + 1}`,
        Contact: { ContactID: "c-new", Name: draft.Contact.Name ?? "Known" },
        Date: `/Date(${Date.parse(draft.Date)}+0000)/`,
        DateString: `${draft.Date}T00:00:00`,
        DueDate: null,
        CurrencyCode: "GBP",
        SubTotal: net / 100,
        TotalTax: tax / 100,
        Total: total,
        AmountDue: total,
        RemainingCredit: total,
        AmountPaid: 0,
        AmountCredited: 0,
        Payments: [],
      };
      made.push(kept);
      return what === "lost" ? { status: 502, text: "" } : answer(many, [kept]);
    }
    if (q.method === "POST") {
      const one = made.find((m) => Object.values(m).includes(id))!;
      one.Status = "DELETED";
      return answer(many, [one]);
    }
    if (!/Invoices$|CreditNotes$/.test(url.pathname)) {
      const one = made.find((m) => Object.values(m).includes(id));
      return one ? answer(many, [one]) : { status: 404, text: "" };
    }
    return answer(many, made);
  });
  return {
    transport,
    made,
    files,
    puts: () =>
      transport.mock.calls.filter(([q]) => q.method === "PUT" && !/Attachments/.test(q.url)),
  };
}

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1]);
const text = (t: string) => new TextEncoder().encode(t);
function setup(
  tasks: (object | null)[],
  world = xero(),
  answers: Record<string, unknown> = {},
  more: Partial<Deps> = {},
) {
  const calls: [string, string, Record<string, unknown>][] = [];
  const left = [...tasks];
  const rpc = (who: string) => async (name: string, args: Record<string, unknown>) => {
    calls.push([who, name, args]);
    const all: Record<string, unknown> = {
      fin_link_take_key: [{ state: "ready", key: KEY, external_id: TENANT }],
      fin_link_lost: true,
      fin_send_open: { link: LINK, provider: "xero", slug: "the-house" },
      fin_send_facts: true,
      fin_send_start: "th-key-1",
      fin_send_done: "sent",
      fin_send_photo: true,
      fin_send_removed: true,
      fin_send_close_round: true,
      fin_send_now: [{ link: LINK, provider: "xero" }],
      ...answers,
    };
    if (name === "fin_send_next") return { data: left.shift() ?? null, error: null };
    if (!(name in all)) return { data: null, error: { code: "XX000", message: `no ${name}` } };
    const a = all[name];
    return a instanceof Error
      ? { data: null, error: { code: a.name, message: a.message } }
      : { data: a, error: null };
  };
  const deps: Deps = {
    user: async (t) => (t === "person" ? "user-1" : null),
    asUser: () => rpc("user"),
    asService: () => rpc("service"),
    xero: { clientId: "CLIENT", clientSecret: "CLIENT-SECRET" },
    siteUrl: "https://hub.example",
    transport: world.transport,
    photo: async () => ({ type: "image/jpeg", bytes: JPEG }),
    sleep: async () => {},
    log: vi.fn(),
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
  const results = () => of("fin_send_done").map((a) => a.p_result as Record<string, unknown>);
  const problem = () => of("fin_send_close_round").map((a) => a.p_problem);
  return { send, calls, of, results, problem, world, deps };
}
const job = { action: "sending", job: JOB };
const mine = { action: "send", org: ORG, bills: [BILL] };

describe("who may start a round", () => {
  it("a job needs its id and nothing else; a wrong, used or old one does nothing", async () => {
    const { send, calls, world } = setup([], xero(), { fin_send_open: null });
    expect((await send({ action: "sending", job: "1 or 1=1" })).status).toBe(400);
    expect(calls).toEqual([]);
    expect(await send(job)).toEqual({ status: 200, body: { skipped: true } });
    expect(calls.map(([who, n]) => `${who} ${n}`)).toEqual(["service fin_send_open"]);
    expect(world.transport).not.toHaveBeenCalled();
  });
  it("a person with a session, for bills that the database says are theirs to send", async () => {
    const a = setup([task()]);
    expect((await a.send(mine, null)).status).toBe(401);
    for (const bills of [[], ["x"], Array(51).fill(BILL), BILL, undefined])
      expect((await a.send({ ...mine, bills }, "person")).status).toBe(400);
    expect(a.calls).toEqual([]);
    expect((await a.send(mine, "person")).body).toEqual({ sent: true });
    expect(a.calls[0].slice(0, 2)).toEqual(["user", "fin_send_now"]);
    expect(a.of("fin_send_next").every((x) => (x.p_bills as string[])[0] === BILL)).toBe(true);
    const no = setup([task()], xero(), {
      fin_send_now: Object.assign(new Error("You can't do this here."), { name: "42501" }),
    });
    expect((await no.send(mine, "person")).body).toMatchObject({ error: "refused" });
    expect(no.world.transport).not.toHaveBeenCalled();
  });
  it("somebody else is sending for this company: said, and nothing is sent twice", async () => {
    const { send, world } = setup([task()], xero(), { fin_send_open: null });
    expect((await send(mine, "person")).body).toEqual({ error: "busy" });
    expect(world.transport).not.toHaveBeenCalled();
  });
});

describe("one bill", () => {
  it("looks, asks the database once more, sends one draft and says what is there", async () => {
    const a = setup([task()]);
    await a.send(job);
    const [[put]] = a.world.puts();
    expect(a.world.puts()).toHaveLength(1);
    expect(put.headers).toMatchObject({ "Idempotency-Key": "th-key-1", "xero-tenant-id": TENANT });
    const body = JSON.parse(put.body as string).Invoices[0];
    expect(body).toMatchObject({
      Type: "ACCPAY",
      Status: "DRAFT",
      InvoiceNumber: "BNF-1",
      Url: `https://hub.example/app/the-house/finance/costs/${BILL}`,
    });
    expect(JSON.stringify(body)).toContain(MARK);
    const order = a.calls.map(([, n]) => n).filter((n) => n.startsWith("fin_send"));
    expect(order).toEqual([
      "fin_send_open",
      "fin_send_facts",
      "fin_send_next",
      "fin_send_start",
      "fin_send_done",
      "fin_send_next",
      "fin_send_close_round",
    ]);
    const asked = a.world.transport.mock.calls.findIndex(([q]) => /Invoices\?/.test(q.url));
    const sent = a.world.transport.mock.calls.findIndex(([q]) => q.method === "PUT");
    expect(asked).toBeGreaterThan(-1);
    expect(asked).toBeLessThan(sent);
    expect(a.results()).toEqual([
      {
        outcome: "sent",
        there: expect.objectContaining({
          id: "made-1",
          status: "draft",
          total: "12000",
          vat: "2000",
          bill_date: "2026-12-10",
          accounts: [FOOD],
          payments: [],
        }),
      },
    ]);
    expect(a.problem()).toEqual([null]);
  });
  it("a switch or the approval went in between: no call at all", async () => {
    const a = setup([task(), task({ send: "other" })], xero(), { fin_send_start: null });
    await a.send(job);
    expect(a.world.puts()).toEqual([]);
    expect(a.results()).toEqual([]);
  });
  it("no answer, a broken one, 408 or 409: nobody knows, so it is looked for and the round ends", async () => {
    for (const what of ["lost", "down", 409] as const) {
      const a = setup([task(), task({ send: "next" })], xero(what));
      await a.send(job);
      expect(a.results()).toEqual([{ outcome: "lost" }]);
      expect(a.world.puts()).toHaveLength(1);
      expect(a.problem()).toEqual(["failed"]);
    }
  });
  it("S3 after a lost answer it is found by our mark, and never sent again", async () => {
    const world = xero("lost");
    await setup([task()], world).send(job);
    expect(world.made).toHaveLength(1);
    // the bill here has changed since: it is looked for by its mark
    const b = setup([task({ kind: "look", number: "OTHER", net: "9000" })], world);
    await b.send(job);
    expect(b.results()).toEqual([
      { outcome: "same", mine: true, there: expect.objectContaining({ id: "made-1" }) },
    ]);
    const c = setup([task({ kind: "look", mark: "TH-000000000000" })], world);
    await c.send(job);
    expect(c.results()).toEqual([{ outcome: "not_there" }]);
    expect(world.puts()).toHaveLength(1);
    expect(c.of("fin_send_start")).toEqual([]);
  });
  it("refused for certain: this bill only, and the next one goes", async () => {
    const a = setup([task(), task({ send: "next" })], xero(400));
    await a.send(job);
    expect(a.results()).toEqual([{ outcome: "refused" }, { outcome: "refused" }]);
    expect(a.problem()).toEqual([null]);
  });
  it("too many calls, not allowed, or the sign-in is over: certainly not made, and the round ends", async () => {
    for (const [what, why] of [
      [429, "busy"],
      [403, "permission"],
      [401, "sign_in_again"],
    ] as const) {
      const a = setup([task(), task({ send: "next" })], xero(what));
      await a.send(job);
      expect(a.results()).toEqual([{ outcome: "later", not_made: true }]);
      expect(a.problem()).toEqual([why]);
    }
  });
  it("Xero counts a penny more: the draft is taken back and a person is told", async () => {
    const a = setup([task()], xero("dearer"));
    await a.send(job);
    expect(a.results()).toEqual([
      { outcome: "figures", removed: true, there: expect.objectContaining({ total: "12001" }) },
    ]);
    expect(a.world.made[0].Status).toBe("DELETED");
  });
  it("it is there already, could be, or can't be sent exactly: nothing is sent", async () => {
    const world = xero();
    await setup([task()], world).send(job);
    const other = { mark: "TH-000000000000" };
    const a = setup(
      [
        task(other),
        task({ ...other, number: "BNF 1" }),
        task({ ...other, number: "BNF-9", vat: "1000", supplier: "Somebody Else" }),
        task({
          ...other,
          send: "another",
          number: "BNF-9",
          supplier: "Somebody Else",
          accounts: { sure: [], maybe: [] },
        }),
      ],
      world,
    );
    await a.send(job);
    expect(a.results()).toEqual([
      { outcome: "same", mine: false, there: expect.objectContaining({ id: "made-1" }) },
      { outcome: "ask", candidates: [expect.objectContaining({ id: "made-1" })] },
      { outcome: "stop", reason: "mixed_vat", detail: { at20: "5000", rest: "5000" } },
      { outcome: "stop", reason: "account", detail: {} },
    ]);
    expect(world.puts()).toHaveLength(1);
  });
  it("the looking does not work: later, and nothing is sent", async () => {
    const world = xero();
    const a = setup(
      [task()],
      world,
      {},
      {
        transport: async (q) =>
          /Invoices/.test(q.url) ? { status: 500, text: "" } : practiceTransport(q),
      },
    );
    await a.send(job);
    expect(a.results()).toEqual([{ outcome: "later" }]);
    expect(a.of("fin_send_start")).toEqual([]);
  });
  it("the database can't be told at once: told again, and after three times it is only looked for", async () => {
    const a = setup([task(), task()], xero(), { fin_send_done: new Error("down") });
    await a.send(job);
    expect(a.results()).toHaveLength(3);
    expect(a.world.puts()).toHaveLength(1);
    expect(a.problem()).toEqual(["failed"]);
  });
  it("keeps enough of Xero's calls of the day for the reading at night, and pauses", async () => {
    for (const [left, sends, problem] of [
      ["1000", 1, null],
      ["149", 0, "day"],
    ] as const) {
      const world = xero();
      const a = setup([task()], {
        ...world,
        transport: vi.fn<Transport>(async (q) => ({
          ...(await world.transport(q)),
          headers: { "x-daylimit-remaining": left },
        })),
      });
      await a.send(job);
      expect(world.made).toHaveLength(sends);
      expect(a.problem()).toEqual([problem]);
    }
    const world = xero();
    const a = setup([task()], {
      ...world,
      transport: vi.fn<Transport>(async (q) =>
        /Invoices/.test(q.url)
          ? { status: 429, text: "", headers: { "x-rate-limit-problem": "day" } }
          : world.transport(q),
      ),
    });
    await a.send(job);
    expect(a.problem()).toEqual(["day"]);
  });
  it("the same bill again and again does not keep a round busy", async () => {
    const a = setup(Array(50).fill(task()), xero(400));
    await a.send(job);
    expect(a.results()).toHaveLength(3);
    expect(a.problem()).toEqual(["busy"]);
  });
});

describe("photos and removals", () => {
  it("a page keeps its name, so a second try replaces it", async () => {
    const a = setup([file(), file({ n: 2, path: "b" })]);
    await a.send(job);
    expect(a.world.files).toEqual(["page-1.jpg", "page-2.jpg"]);
    expect(a.of("fin_send_photo").map((p) => p.p_state)).toEqual(["sent", "sent"]);
  });
  it("one that can never go says why", async () => {
    for (const [photo, why] of [
      [null, "gone"],
      [{ type: "image/heic", bytes: new Uint8Array(1) }, "kind"],
      [{ type: "image/png", bytes: new Uint8Array(10 * 1024 * 1024 + 1) }, "big"],
      // what it says it is, and is not: the store looks only at the type that the sender gave
      [{ type: "image/png", bytes: text("<script>alert(1)</script>") }, "kind"],
      [{ type: "image/png", bytes: JPEG }, "kind"],
      [{ type: "image/jpeg", bytes: text("%PDF-1.7") }, "kind"],
      [{ type: "application/pdf", bytes: text("MZ") }, "kind"],
      [{ type: "image/jpeg", bytes: new Uint8Array(0) }, "kind"],
    ] as const) {
      const a = setup([file()], xero(), {}, { photo: async () => photo });
      await a.send(job);
      expect(a.of("fin_send_photo")).toMatchObject([{ p_state: "bad", p_why: why }]);
      expect(a.world.files).toEqual([]);
    }
  });
  it("a photo or a PDF goes with its own kind", async () => {
    for (const [type, bytes, name] of [
      ["image/jpeg", JPEG, "page-1.jpg"],
      [
        "image/png",
        new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]),
        "page-1.png",
      ],
      ["application/pdf", text("%PDF-1.7"), "page-1.pdf"],
      // a few programs write something before it, and readers allow that
      ["application/pdf", text("\n\n%PDF-1.4"), "page-1.pdf"],
    ] as const) {
      const a = setup([file()], xero(), {}, { photo: async () => ({ type, bytes }) });
      await a.send(job);
      expect(a.of("fin_send_photo")).toMatchObject([{ p_state: "sent" }]);
      expect(JSON.stringify(a.world.files)).toContain(name);
    }
  });
  it("our own storage is down: later", async () => {
    const a = setup([file()], xero(), {}, { photo: () => Promise.reject(new Error("storage")) });
    await a.send(job);
    expect(a.of("fin_send_photo")).toMatchObject([{ p_state: "later" }]);
  });
  it("S4 a voided bill takes its draft along; an approved one stays, and the database hears how it is", async () => {
    const world = xero();
    const first = setup([task()], world);
    await first.send(job);
    const { print } = first.results()[0].there as { print: string };
    const gone = { kind: "remove", send: SEND, external_id: "made-1", credit: false, print };
    world.made[0].Status = "AUTHORISED";
    const a = setup([gone], world);
    await a.send(job);
    expect(world.made[0].Status).toBe("AUTHORISED");
    expect(a.of("fin_send_removed")[0].p_there).toMatchObject({ status: "approved" });
    world.made[0].Status = "DRAFT";
    const b = setup([gone], world);
    await b.send(job);
    expect(world.made[0].Status).toBe("DELETED");
    expect(b.of("fin_send_removed")[0].p_there).toMatchObject({ status: "deleted" });
    const c = setup([{ ...gone, external_id: "never" }], world);
    await c.send(job);
    expect(c.of("fin_send_removed")[0].p_there).toBeNull();
  });
});

describe("what comes back at night", () => {
  const claimed = {
    link: LINK,
    provider: "xero",
    split: null,
    options: [],
    months: [],
    bank_day: null,
    bills_from: null,
    paid_from: "2026-06-01",
    sent: { bills: ["made-1", "gone"], credits: [], since: null, asked_at: "2027-01-02T02:00:00Z" },
  };
  const reading = {
    fin_link_claim: claimed,
    fin_link_checked: true,
    fin_link_save_sent: "saved",
    fin_link_read_done: true,
  };
  it("these bills as they are; one that is not there is said to be deleted", async () => {
    const world = xero();
    await setup([task()], world).send(job);
    Object.assign(world.made[0], {
      Status: "PAID",
      AmountPaid: 120,
      AmountDue: 0,
      Payments: [
        { PaymentID: "p1", Date: `/Date(${Date.parse("2026-12-20")}+0000)/`, Amount: 120 },
      ],
    });
    const a = setup([], world, reading);
    await a.send({ action: "nightly", job: JOB });
    expect(a.of("fin_link_save_sent")).toMatchObject([
      {
        p_asked_at: "2027-01-02T02:00:00Z",
        p_problem: null,
        p_rows: [
          {
            id: "made-1",
            status: "paid",
            paid: "12000",
            payments: [{ id: "p1", on: "2026-12-20", pence: "12000" }],
          },
          { id: "gone", status: "deleted" },
        ],
      },
    ]);
    expect(a.of("fin_link_read_done")[0].p_problem).toBeNull();
  });
  it("one of ours that can't be read stays as it was, and the others are kept", async () => {
    const world = xero();
    await setup([task()], world).send(job);
    const a = setup(
      [],
      {
        ...world,
        transport: vi.fn<Transport>(async (q) =>
          /Invoices\/gone/.test(q.url)
            ? { status: 200, text: '{"Invoices": [{"Type": "ACCPAY", "Status": "NEW"}]}' }
            : world.transport(q),
        ),
      },
      reading,
    );
    await a.send({ action: "nightly", job: JOB });
    expect(a.of("fin_link_save_sent")).toMatchObject([
      { p_problem: null, p_rows: [{ id: "made-1", status: "draft" }] },
    ]);
  });
  it("can't be read: said, and nothing of it is changed", async () => {
    const world = xero();
    const a = setup([], world, reading, {
      transport: async (q) =>
        /Invoices/.test(q.url)
          ? { status: 200, text: '{"Invoices": [{"Type": "ACCREC"}]}' }
          : practiceTransport(q),
    });
    await a.send({ action: "nightly", job: JOB });
    expect(a.of("fin_link_save_sent")).toMatchObject([{ p_rows: null, p_problem: "unreadable" }]);
  });
});

describe("the practice", () => {
  it("sends to nobody, and is told by the database what it has", async () => {
    const a = setup([task(), file()], xero(), {
      fin_send_open: { link: LINK, provider: "mock_xero", slug: "the-house" },
      fin_link_practice_sent: [],
    });
    await a.send(job);
    expect(a.results()).toMatchObject([
      { outcome: "sent", there: { status: "draft", total: "12000" } },
    ]);
    expect(a.world.transport).not.toHaveBeenCalled();
    expect(a.of("fin_link_practice_sent").length).toBeGreaterThan(0);
    // what was already there from before is never sent again
    const sent = [
      {
        id: "x",
        credit: false,
        supplier: "Brand New Fishmonger",
        number: "BNF-1",
        bill_date: "2026-12-10",
        due_date: null,
        total_pence: "12000",
        vat_pence: "2000",
        accounts: [FOOD],
        gone: false,
        days: 2,
        today: "2026-12-20",
      },
    ];
    const b = setup([task()], xero(), {
      fin_send_open: { link: LINK, provider: "mock_xero", slug: "the-house" },
      fin_link_practice_sent: sent,
    });
    await b.send(job);
    expect(b.results()).toMatchObject([{ outcome: "same", mine: false }]);
  });
});
