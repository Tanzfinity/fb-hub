import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import {
  heldAnswer,
  heldFigures,
  heldRows,
  heldSections,
  heldTotals,
  heldTrust,
  keptRows,
  ranOutRows,
  sameAsCash,
  type HeldKind,
  type HeldRow,
  type MoneyHeld,
} from "./money-held";
import type { Say } from "./pl-words";

const t = createTranslator({ locale: "en-GB", messages, namespace: "finance" }) as unknown as Say;

const row = (kind: HeldKind, x: Partial<HeldRow> = {}): HeldRow => ({
  kind,
  state: "ok",
  start_pence: 0,
  opened_pence: 0,
  received_pence: 0,
  used_pence: 0,
  given_back_pence: 0,
  ran_out_pence: 0,
  kept_pence: 0,
  no_show_pence: 0,
  company_pence: 0,
  hidden: false,
  end_pence: 0,
  written_on: null,
  ...x,
});
const unknown = { start_pence: null, end_pence: null };
const held = (kinds: HeldRow[], x: Partial<MoneyHeld> = {}): MoneyHeld => ({
  month: "2026-12-01",
  on_day: "2026-12-27",
  today: "2026-12-27",
  kinds,
  unpriced: { count: 0, pence: 0 },
  ran_out: [],
  kept: [],
  to_answer: [],
  no_sale: { count: 0, pence: 0 },
  owed_back_pence: 0,
  days: { tips: null, vouchers_sold: null, deposits: null },
  elsewhere: false,
  typed: {},
  ...x,
});
const full = held([
  row("event_deposits", {
    start_pence: 120_000,
    received_pence: 50_000,
    used_pence: 120_000,
    given_back_pence: 10_000,
    end_pence: 40_000,
  }),
  row("spa_vouchers", {
    start_pence: 15_000,
    used_pence: 6_000,
    ran_out_pence: 2_000,
    end_pence: 7_000,
  }),
  row("room_deposits", { start_pence: 30_000, end_pence: 30_000, written_on: "2026-11-30" }),
  row("vouchers_other", { state: "not_recorded", ...unknown }),
  row("tips", {
    start_pence: null,
    opened_pence: 33_000,
    end_pence: 33_000,
    written_on: "2026-12-05",
  }),
  row("other", { written_on: "2026-11-30" }),
]);
const cells = (h: MoneyHeld, key: string) =>
  heldRows(t, h)
    .find((r) => r.key === key)!
    .cells.map((c) => c.value);

describe("money held for others", () => {
  it("adds up: the start, what was first written down, received, less what went out, is the end", () => {
    const s = heldTotals(full);
    expect(s).toEqual({
      start: 165_000,
      opened: 33_000,
      received: 50_000,
      used: 126_000,
      givenBack: 10_000,
      ranOut: 2_000,
      kept: 0,
      end: 110_000,
    });
    expect(s.start! + s.opened + s.received - s.used - s.givenBack - s.ranOut).toBe(s.end);
  });

  it("has one row a kind, with where it is from, and a total", () => {
    const rows = heldRows(t, full);
    expect(rows.map((r) => r.key)).toEqual([
      "event_deposits",
      "spa_vouchers",
      "room_deposits",
      "vouchers_other",
      "tips",
      "other",
      "total",
    ]);
    expect(cells(full, "event_deposits")).toEqual([
      "£1,200",
      "£500",
      "£1,200",
      "£100",
      "",
      "£0",
      "£400",
    ]);
    expect(rows[0].note).toBe("From Events, on 27/12/2026");
    expect(rows[2].note).toBe("Written down on 30/11/2026");
    expect(cells(full, "total").at(-1)).toBe("£1,100");
  });

  it("never shows £0 for what nobody has written down, or what isn't connected", () => {
    expect(cells(full, "vouchers_other")).toEqual([
      "Not recorded",
      "",
      "",
      "",
      "",
      "",
      "Not recorded",
    ]);
    const off = held([row("event_deposits", { state: "not_connected", ...unknown })]);
    expect(cells(off, "event_deposits")).toEqual([
      "Not connected",
      "",
      "",
      "",
      "",
      "",
      "Not connected",
    ]);
    expect(cells(off, "total")).toEqual(["Not recorded", "", "", "", "", "", "Not recorded"]);
    // Without a total only what isn't connected is worth saying.
    expect(heldAnswer(t, off)).toEqual({
      answer: "Nothing says yet what you hold for others.",
      why: "Not connected, so not known: deposits for events.",
    });
  });

  it("says what was there when it was first written down, so the row still adds up", () => {
    const tips = heldRows(t, full).find((r) => r.key === "tips")!;
    expect(tips.cells[0].value).toBe("Not recorded");
    expect(tips.note).toBe("Written down on 05/12/2026. £330 was there the first time");
  });

  it("answers with the total and names what isn't in it", () => {
    const h = { ...full, unpriced: { count: 2, pence: 15_000 } };
    expect(heldAnswer(t, h)).toEqual({
      answer: "£1,100 is recorded as held for others on 27/12/2026. The total isn’t complete.",
      why: "Not in this total: other vouchers. 2 spa vouchers have no recorded price: the value left, £150, is used.",
    });
    expect(heldAnswer(t, held([row("tips", { end_pence: 500 })]))).toEqual({
      answer: "You hold £5 for others on 27/12/2026. Not counted as your money yet.",
      why: undefined,
    });
    expect(heldFigures(t, h).map((f) => [f.key, f.value])).toEqual([
      ["total", "£1,100"],
      ["deposits", "£700"],
      ["vouchers", "£70"],
      ["tips", "£330"],
    ]);
    expect(
      heldFigures(t, held([row("tips", { state: "not_recorded", ...unknown })]))[3].value,
    ).toBe("Not recorded");
  });

  it("shows the value of vouchers without a price, and says that it isn't what was paid", () => {
    const [first] = heldTrust(t, { ...full, unpriced: { count: 2, pence: 15_000 } });
    expect(first).toMatchObject({
      title: "2 spa vouchers",
      meta: "Price not recorded, value left used: £150. Record what was paid in Spa",
      word: "Estimate",
      good: false,
    });
  });

  it("names deposits without an event that will be a sale, and properties that wrote nothing down", () => {
    const h = held([row("tips", { state: "partly", end_pence: 100, written_on: "2026-12-01" })], {
      no_sale: { count: 1, pence: 70_000 },
      elsewhere: true,
    });
    expect(heldTrust(t, h).map((r) => r.key)).toEqual(["no_sale", "tips", "elsewhere"]);
  });

  it("lists vouchers that ran out by day, never as a sale", () => {
    const h = held([], {
      ran_out: [{ day: "2026-11-30", paid_pence: 4_000, unpriced_count: 1, unpriced_pence: 3_000 }],
    });
    expect(ranOutRows(t, h)).toEqual([
      {
        key: "2026-11-30",
        title: "Ran out on 30/11/2026",
        meta: "And 1 voucher worth £30, price paid not recorded",
        word: "£40",
        pence: 4_000,
      },
    ]);
  });

  it("has the same words in the download", () => {
    const [table] = heldSections(t, full);
    expect(table.columns.map((c) => c.label)).toEqual([
      "Money held",
      "At the start",
      "Received",
      "Used or paid out",
      "Given back",
      "Ran out",
      "Kept",
      "At the end",
    ]);
    expect(table.rows).toHaveLength(7);
    // Amounts are numbers, what isn't known is a word.
    expect(table.columns.slice(1).every((c) => c.kind === "pence")).toBe(true);
    expect(table.rows[0].slice(1)).toEqual([120_000, 50_000, 120_000, 10_000, "", 0, 40_000]);
    expect(table.rows[3].at(-1)).toBe("Not recorded");
  });

  it("says what isn't connected in the headline, the figures and the trust, and never that everything is recorded", () => {
    const none = (["room_deposits", "vouchers_other", "tips", "other"] as const).map((k) =>
      row(k, { written_on: "2026-12-27" }),
    );
    const h = held([
      row("event_deposits", { state: "not_connected", ...unknown }),
      row("spa_vouchers", { state: "not_connected", ...unknown }),
      row("spa_unpriced", { state: "not_connected", ...unknown }),
      ...none,
    ]);
    expect(heldAnswer(t, h)).toEqual({
      answer: "£0 is recorded as held for others on 27/12/2026. The total isn’t complete.",
      why: "Not connected, so not known: deposits for events, spa vouchers.",
    });
    expect(heldFigures(t, h).map((f) => f.note)).toEqual([
      "On 27/12/2026, not complete",
      "Without deposits for events: not connected",
      "Without spa vouchers: not connected",
      undefined,
    ]);
    expect(heldTrust(t, h).map((r) => [r.key, r.word, r.good])).toEqual([
      ["event_deposits", "Not connected", false],
      ["spa_vouchers", "Not connected", false],
    ]);
    // Nothing typed either: the figure is a word, not £0.
    expect(heldFigures(t, held(h.kinds.slice(0, 3)))[1].value).toBe("Not connected");
  });

  it("gives vouchers without a price their own line, in the total, and only while there are any", () => {
    const h = held(
      [row("spa_vouchers"), row("spa_unpriced", { start_pence: 200_000, end_pence: 200_000 })],
      { unpriced: { count: 20, pence: 200_000 } },
    );
    const line = heldRows(t, h)[1];
    expect(line.name).toBe("Spa vouchers, price not recorded");
    expect(line.note).toBe("From Spa, on 27/12/2026. Price not recorded, value left used");
    expect(cells(h, "total").at(-1)).toBe("£2,000");
    expect(heldFigures(t, h).find((f) => f.key === "vouchers")!.value).toBe("£2,000");
    expect(heldRows(t, held([row("spa_unpriced")])).map((r) => r.key)).toEqual(["total"]);
  });

  it("lists deposits that were kept and guests who didn't come, in a column of their own", () => {
    const h = held(
      [
        row("event_deposits", { start_pence: 200_000, kept_pence: 200_000 }),
        row("spa_vouchers", { start_pence: 6_000, no_show_pence: 6_000 }),
      ],
      {
        kept: [
          { day: "2026-12-05", what: "deposit", pence: 200_000 },
          { day: "2026-12-11", what: "no_show", pence: 6_000 },
        ],
      },
    );
    expect(cells(h, "event_deposits")[5]).toBe("£2,000");
    expect(heldRows(t, h)[1].note).toContain("£60 kept for treatments the guest didn’t come to");
    expect(keptRows(t, h).map((r) => [r.title, r.word])).toEqual([
      ["Deposit kept on 05/12/2026", "£2,000"],
      ["Guest didn’t come on 11/12/2026", "£60"],
    ]);
    expect(heldSections(t, h).map((s) => s.heading)).toContain("Kept, and not a sale");
    const s = heldTotals(h);
    expect(s.start! + s.received - s.used - s.givenBack - s.ranOut - s.kept).toBe(s.end);
  });

  it("says which part of the tips is the company's own amount", () => {
    const h = held([
      row("tips", { end_pence: 33_000, company_pence: 23_000, written_on: "2026-12-01" }),
    ]);
    expect(heldRows(t, h)[0].note).toContain(
      "£230 of it is the amount typed for the whole company",
    );
    expect(heldTrust(t, h)[0]).toMatchObject({ key: "company", word: "Estimate" });
  });

  it("says why the cash flow holds less while a credit note says that money is owed back", () => {
    const h = held([row("event_deposits", { end_pence: 200_000 })], { owed_back_pence: 200_000 });
    expect(heldTrust(t, h, true)).toEqual([
      {
        key: "owed",
        title: "Money to give back",
        meta: "£2,000 is owed back by a credit note. It is held until you give it back. The cash flow counts it as given back today, so it holds £2,000 less",
        word: "Look at it",
        good: false,
      },
    ]);
    expect(JSON.stringify(heldSections(t, h, true))).toContain("so it holds £2,000 less");
  });
  it("compares with the cash flow only for one company, as a whole, today", () => {
    const one = { companies: [{ archived: false }, { archived: true }] };
    const h = held([row("tips")]);
    expect(sameAsCash(one, null, h)).toBe(true);
    expect(sameAsCash(one, "a", h)).toBe(false);
    expect(sameAsCash(one, null, { ...h, on_day: "2026-11-30" })).toBe(false);
    expect(sameAsCash({ companies: [...one.companies, { archived: false }] }, null, h)).toBe(false);
    expect(heldTrust(t, h, true)[0].meta).toBe("The cash flow holds back the same total today");
    expect(heldTrust(t, h)[0].meta).toBe("No amount is missing on this day");
  });
});

describe("tips typed for the whole company, for somebody who may not see the cash flow", () => {
  const only = held([
    row("event_deposits", { end_pence: 5_000 }),
    row("tips", { state: "not_recorded", hidden: true, ...unknown }),
  ]);
  const older = held([
    row("tips", {
      state: "partly",
      hidden: true,
      start_pence: 4_000,
      end_pence: 4_000,
      written_on: "2026-11-20",
    }),
  ]);
  it("says that an amount is there, in the table, the figures, the answer and the checks", () => {
    const cells = heldRows(t, only)[1].cells;
    expect(cells[6]).toEqual({ value: "Typed for the whole company", quiet: true });
    expect(cells.some((c) => c.pence !== undefined)).toBe(false);
    expect(heldFigures(t, only)[3]).toMatchObject({
      value: "Not shown",
      note: "Typed for the whole company",
    });
    expect(heldAnswer(t, only)).toEqual({
      answer: "£50 is recorded as held for others on 27/12/2026. The total isn’t complete.",
      why: "Not in this total: tips for the team, typed for the whole company.",
    });
    const trust = heldTrust(t, only);
    expect(trust).toHaveLength(1);
    expect(trust[0]).toMatchObject({ key: "tips", word: "Not in the total", good: false });
    expect(trust[0].meta).toContain("typed for the whole company");
    expect(JSON.stringify(heldSections(t, only))).toContain("Typed for the whole company");
  });
  it("keeps an older amount of the property and says that the newer one isn't in it", () => {
    expect(heldRows(t, older)[0].note).toContain("typed for the whole company");
    expect(heldRows(t, older)[0].note).not.toContain("Not every property");
    expect(heldFigures(t, older)[3]).toMatchObject({
      value: "£40",
      note: "Without what is typed for the whole company",
    });
    expect(heldAnswer(t, older).answer).toContain("isn’t complete");
  });
  it("says it when nothing else is known", () => {
    const h = held([row("tips", { state: "not_recorded", hidden: true, ...unknown })]);
    expect(heldAnswer(t, h).why).toBe(
      "Not in this total: tips for the team, typed for the whole company.",
    );
  });
});
