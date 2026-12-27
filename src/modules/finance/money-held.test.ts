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
  ranOutRows,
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
  no_sale: { count: 0, pence: 0 },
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
    expect(cells(full, "event_deposits")).toEqual(["£1,200", "£500", "£1,200", "£100", "", "£400"]);
    expect(rows[0].note).toBe("From Events, on 27/12/2026");
    expect(rows[2].note).toBe("Written down on 30/11/2026");
    expect(cells(full, "total").at(-1)).toBe("£1,100");
  });

  it("never shows £0 for what nobody has written down, or what isn't connected", () => {
    expect(cells(full, "vouchers_other")).toEqual(["Not recorded", "", "", "", "", "Not recorded"]);
    const off = held([row("event_deposits", { state: "not_connected", ...unknown })]);
    expect(cells(off, "event_deposits")).toEqual([
      "Not connected",
      "",
      "",
      "",
      "",
      "Not connected",
    ]);
    expect(cells(off, "total")).toEqual(["Not recorded", "", "", "", "", "Not recorded"]);
    // Without a total nothing is missing from it.
    expect(heldAnswer(t, { ...off, unpriced: { count: 1, pence: 1 } })).toEqual({
      answer: "Nothing says yet what you hold for others.",
      why: undefined,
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
      answer: "You hold £1,100 for others on 27/12/2026. It isn’t yours to spend.",
      why: "Not in this total: other vouchers, 2 spa vouchers without a price.",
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
      meta: "Price paid not recorded. £150 of value is left",
      word: "Not in the total",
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
      "At the end",
    ]);
    expect(table.rows).toHaveLength(7);
  });
});
