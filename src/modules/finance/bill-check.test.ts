import { describe, expect, it } from "vitest";
import {
  checkBill,
  costOf,
  differences,
  joinable,
  unitPounds,
  unitPrice,
  type CheckLine,
} from "./bill-check";

const line = (ordered: string | null, price: string, arrived: string, billed: string, at: string) =>
  ({ ordered, price, arrived, billed, billedPrice: at }) satisfies CheckLine;
/** The bill of the drawing: 2 kg of chicken did not come, and lamb is 80p a kg dearer. */
const marlow = [
  line("10", "2400", "10", "10", "2400"),
  line("20", "650", "18", "20", "650"),
  line("8", "1300", "8", "8", "1380"),
];

describe("checkBill", () => {
  it("tells what is short from what is dearer", () => {
    const { lines, total } = checkBill(marlow);
    expect(total).toEqual({
      ordered: 47400,
      arrived: 46100,
      billed: 48040,
      short: 1300,
      dearer: 640,
      difference: 1940,
    });
    expect(lines.map((l) => [l?.short, l?.dearer])).toEqual([
      [0, 0],
      [1300, 0],
      [0, 640],
    ]);
  });

  it("puts a line that is short and dearer in both, and they add up", () => {
    // 5 billed at 1.20, 4 arrived, ordered at 1.00: 1.20 for what never came, 0.80 for the price
    const { total } = checkBill([line("5", "100", "4", "5", "120")]);
    expect(total).toMatchObject({ short: 120, dearer: 80, difference: 200 });
  });

  it("uses the usual price without an order, and has no ordered total", () => {
    const { lines, total } = checkBill([line(null, "100", "30", "30", "110")]);
    expect(lines[0]?.ordered).toBeNull();
    expect(total).toMatchObject({ ordered: null, arrived: 3000, dearer: 300 });
  });

  it("keeps part-pennies until the end", () => {
    // 0.4p each: 1,000 are £4.00, not nothing
    expect(checkBill([line("1000", "0.4", "1000", "1000", "0.4")]).total.billed).toBe(400);
    expect(checkBill([line("3", "33.3333", "3", "3", "33.3333")]).total.billed).toBe(100);
  });

  it("knows what the bill has to be: rounded by line or in total", () => {
    // 100.5p twice: £2.02 by line, £2.01 in total
    const { total, least } = checkBill([
      line("1", "100.5", "1", "1", "100.5"),
      line("1", "100.5", "1", "1", "100.5"),
    ]);
    expect([total.billed, least]).toEqual([202, 201]);
    expect(checkBill(marlow).least).toBe(48040);
  });

  it("shows a bill that is lower than expected as below zero", () => {
    expect(checkBill([line("10", "100", "10", "8", "90")]).total).toMatchObject({
      short: -180,
      dearer: -100,
      difference: -280,
    });
  });

  it("has nothing for a line whose figures are not typed yet", () => {
    const { lines, total } = checkBill([line("1", "100", "1", "", "100"), ...marlow]);
    expect(lines[0]).toBeNull();
    expect(total.billed).toBe(48040);
  });
});

describe("unit prices", () => {
  it.each([
    ["650.0000", "£6.50"],
    ["0.4000", "£0.004"],
    ["138000", "£1,380.00"],
    ["12.5", "£0.125"],
  ])("writes %s pence as %s", (pence, words) => expect(unitPrice(pence)).toBe(words));

  it.each([
    ["6.50", "650"],
    ["£1,380", "138000"],
    ["0.004", "0.4"],
    ["0.0000001", null],
    ["six", null],
    ["", null],
  ])("reads %s as %s pence", (typed, pence) => expect(unitPounds(typed)).toBe(pence));
});

describe("differences", () => {
  const row = (over: object) => ({
    line_id: "a",
    short_pence: 0,
    price_pence: 0,
    decision: null,
    claims: [],
    ...over,
  });
  it("asks about what is billed too much, and not under the amount that the business lets go", () => {
    const rows = [
      row({ line_id: "chicken", short_pence: 1300 }),
      row({ line_id: "lamb", price_pence: 640 }),
      row({ line_id: "less", price_pence: -50 }),
    ];
    expect(differences(rows, 0).map((d) => [d.line.line_id, d.part, d.pence])).toEqual([
      ["chicken", "short", 1300],
      ["lamb", "price", 640],
    ]);
    expect(differences(rows, 640).map((d) => d.line.line_id)).toEqual(["chicken"]);
  });
  it("still shows a small one that somebody decided", () => {
    const claim = { id: "c", part: "price" as const, pence: 640 };
    expect(differences([row({ price_pence: 640, claims: [claim] })], 1000)).toHaveLength(1);
  });
  it("has what is left to do when a credit came in part", () => {
    const claims = [
      { id: "in", part: "short" as const, pence: 1000, joined: "note" },
      { id: "open", part: "short" as const, pence: 300 },
    ];
    const rest = differences([row({ short_pence: 1300, claims })], 0);
    expect(rest.map((d) => [d.claim?.id, d.pence])).toEqual([["open", 300]]);
    const [done] = differences([row({ short_pence: 1000, claims: claims.slice(0, 1) })], 0);
    expect([done.claim?.id, done.pence]).toEqual(["in", 1000]);
  });
});

describe("joinable", () => {
  const delivery = (id: string, supplier: string | null, location_id = "house") => ({
    batch_id: id,
    supplier,
    location_id,
  });
  const all = [
    delivery("a", "Marlow Butchers"),
    delivery("b", "Dale Dairy"),
    delivery("c", null),
    delivery("d", "Marlow Butchers", "inn"),
  ];
  it("offers the deliveries of that supplier and property, and those without a supplier", () => {
    expect(joinable(all, " marlow  butchers", "house").map((d) => d.batch_id)).toEqual(["a", "c"]);
  });
  it("offers nothing before both are known", () => {
    expect(joinable(all, "", "house")).toEqual([]);
    expect(joinable(all, "Marlow Butchers", "")).toEqual([]);
  });
});

describe("costOf", () => {
  const short = (claims: object[] = []) => [
    { line_id: "a", short_pence: 1300, price_pence: 0, decision: null, claims: claims as never },
  ];
  it("leaves out what never came, asked for or not yet", () => {
    expect(costOf(48040, short())).toBe(46740);
    expect(costOf(48040, short([{ id: "c", part: "short", pence: 1300 }]))).toBe(46740);
  });
  it("takes off what came back in part, and not what nobody asks for", () => {
    const claims = [
      { id: "in", part: "short", pence: 1000, joined: "note" },
      { id: "no", part: "short", pence: 300, dropped: "Too small" },
    ];
    expect(costOf(48040, short(claims))).toBe(47040);
  });
  it("is all of the bill once nobody asks for it back", () => {
    expect(
      costOf(48040, short([{ id: "c", part: "short", pence: 1300, dropped: "Not worth it" }])),
    ).toBe(48040);
  });
});
