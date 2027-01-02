import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import { monthGaps } from "./month-gaps";
import type { FinanceSetup } from "./setup";
import {
  canBeNothing,
  daysToAsk,
  missingByProperty,
  reasonFor,
  unanswered,
  isWholeAccounts,
  usesAccounts,
  type MissingLine,
  type MonthRow,
} from "./missing";

const row = (over: Partial<MonthRow>): MonthRow => ({
  location_id: "a",
  area: "shared",
  line: "rent",
  status: "missing",
  source: "not_entered",
  ...over,
});

describe("missingByProperty", () => {
  it("lists each line once, in the order of the profit and loss, and only what stops a month", () => {
    const list = missingByProperty([
      row({ line: "rent" }),
      row({ line: "wages", area: "rooms", status: "not_connected" }),
      row({ line: "wages", area: "shared", status: "not_connected" }),
      row({ line: "sales_rooms", status: "ok", source: "typed" }),
      row({ line: "energy", status: "held_by_business", source: "business_wide" }),
      row({ line: "stock_food", status: "estimate", source: "stock" }),
      row({ line: "sales_spa", status: "choose_source", source: "typed_and_spa" }),
    ]);
    expect(list.get("a")).toEqual([
      { line: "sales_spa", status: "choose_source", source: "typed_and_spa", fix: "sources" },
      { line: "wages", status: "not_connected", source: "not_entered", fix: "sources" },
      { line: "rent", status: "missing", source: "not_entered", fix: "costs" },
    ]);
  });

  it("a month that comes from the accounts is corrected there, and an open account is a gap", () => {
    const rows = [
      row({ line: "rent", source: "not_in_accounts" }),
      row({ line: "wages", source: "not_in_accounts" }),
      row({ line: "accounts_not_matched", status: "ok", source: "accounts" }),
      row({ line: "energy", status: "ok", source: "accounts" }),
    ];
    expect(missingByProperty(rows).get("a")).toEqual([
      { line: "wages", status: "missing", source: "not_in_accounts", fix: "accounts" },
      { line: "rent", status: "missing", source: "not_in_accounts", fix: "accounts" },
      { line: "accounts_not_matched", status: "not_matched", source: "accounts", fix: "accounts" },
    ]);
    expect(usesAccounts(rows, "a")).toBe(true);
    expect(usesAccounts(rows, null)).toBe(false);
    // hidden from this person, but still not done
    const hidden = [
      row({ line: "accounts_not_matched", status: "hidden", source: "accounts_not_matched" }),
    ];
    expect(missingByProperty(hidden).get("a")?.[0].fix).toBe("accounts");
  });

  it("what a company's accounts do not split is not the accounts of the whole business", () => {
    for (const source of ["accounts_part", "accounts_part_and_costs"]) {
      const rows = [row({ location_id: null, line: "energy", status: "ok", source })];
      expect(isWholeAccounts(rows)).toBe(false);
      // what was typed for that company would not count: depreciation and tax are matched in its accounts
      expect(unanswered(rows, []).find((m) => m.line === "tax")?.fix).toBe("accounts");
      const setup = {
        whole_business: true,
        locations: [{ id: "a", name: "House", line_choices: [] }],
        closed_locations: [],
      } as unknown as FinanceSetup;
      const month = { rows: [...rows, row({})], days: new Map(), unentered: [], closed: [] };
      const gaps = monthGaps(setup, month, "2026-11-01");
      expect(gaps).toMatchObject({ whole: false, complete: false });
      expect(gaps.missing.get("a")?.map((m) => m.line)).toEqual(["rent"]);
    }
    for (const source of ["accounts", "not_in_accounts"])
      expect(isWholeAccounts([row({ location_id: null, source })])).toBe(true);
  });

  it("a cost of the business that no company is said to pay counts, and is a gap", () => {
    const rows = [
      row({ location_id: null, line: "marketing", status: "ok", source: "regular_no_company" }),
      row({ location_id: null, line: "admin", status: "ok", source: "bills" }),
    ];
    const list = missingByProperty(rows).get(null) ?? [];
    expect(list).toEqual([
      { line: "marketing", status: "no_company", source: "regular_no_company", fix: "costs" },
    ]);
    const can = { manage: true, whole: true, enter: true };
    expect(reasonFor(list[0], can)).toBe("noCompany");
    expect(reasonFor(list[0], { ...can, enter: false })).toBe("noCompanyAsk");
    expect(canBeNothing(list[0])).toBe(false);
    for (const key of ["noCompany", "noCompanyAsk"] as const)
      expect(messages.finance.start.why[key]).toContain("company");
    expect(messages.finance.start.status).toHaveProperty("no_company");
    expect(messages.finance.pl.words).toHaveProperty("no_company");
  });

  it("what a split in Xero leaves with the business is added to the properties, and is not their accounts", () => {
    const own = (over: Partial<MonthRow>) => row({ location_id: null, status: "ok", ...over });
    const loose = own({
      line: "accounts_not_matched",
      status: "not_matched",
      source: "accounts_not_matched",
    });
    const property = row({ line: "laundry", status: "ok", source: "accounts" });
    expect(isWholeAccounts([own({ source: "accounts" }), property])).toBe(true);
    expect(isWholeAccounts([loose])).toBe(true);
    expect(isWholeAccounts([own({ source: "accounts_part" }), loose, property])).toBe(false);
    // the part has nothing but accounts without a line
    expect(isWholeAccounts([loose, property])).toBe(false);
    expect(isWholeAccounts([property])).toBe(false);
  });

  it("depreciation that the accounts of the whole business do not have is matched, not typed", () => {
    const rows = [row({ location_id: null, line: "rent", status: "ok", source: "accounts" })];
    expect(unanswered(rows, ["a"]).map((u) => [u.line, u.fix])).toEqual([
      ["depreciation", "accounts"],
      ["interest_paid", "accounts"],
      ["tax", "accounts"],
    ]);
  });

  it("says who can match an account", () => {
    const [m, rent] = [
      { line: "accounts_not_matched", status: "not_matched", source: "accounts", fix: "accounts" },
      { line: "rent", status: "missing", source: "not_in_accounts", fix: "accounts" },
    ] as MissingLine[];
    const can = { manage: true, whole: true, match: true };
    expect(reasonFor(m, can)).toBe("accountsMatch");
    expect(reasonFor(rent, can)).toBe("accountsNone");
    // The accounts of the whole business: every property has to say that it does not use it.
    expect(reasonFor(rent, { ...can, everywhere: true })).toBe("accountsNoneAll");
    expect(reasonFor({ ...rent, line: "tax" }, { ...can, everywhere: true })).toBe("accountsNone");
    expect(reasonFor(m, { ...can, match: false })).toBe("accountsMatchAsk");
    expect(reasonFor(rent, { ...can, match: false })).toBe("accountsNoneAsk");
  });

  it("where pay comes from is chosen by somebody who can see pay", () => {
    const m = (line: string, status: string): MissingLine =>
      ({ line, status, source: "x", fix: "sources" }) as MissingLine;
    const can = { manage: true, whole: true };
    expect(reasonFor(m("agency", "choose_source"), can)).toBe("choose_sourceAsk");
    expect(reasonFor(m("wages", "not_connected"), can)).toBe("payConnectAsk");
    expect(reasonFor(m("agency", "choose_source"), { ...can, match: true })).toBe("choose_source");
    expect(reasonFor(m("stock_food", "choose_source"), can)).toBe("choose_source");
  });

  it("wages beside agency staff have their own words, and can be said to be nothing", () => {
    const list = missingByProperty([
      row({ line: "wages", status: "missing", source: "beside_agency" }),
      row({ line: "agency", status: "estimate", source: "clock" }),
    ]);
    const [m] = [...list.values()][0];
    expect(m).toMatchObject({ line: "wages", fix: "pay" });
    expect(canBeNothing(m)).toBe(true);
    const can = { manage: true, whole: true };
    expect(reasonFor(m, { ...can, enter: true })).toBe("agencyOthers");
    expect(reasonFor(m, can)).toBe("agencyOthersAsk");
  });

  it("a cost in the accounts that the business pays too has its own words", () => {
    const m: MissingLine = {
      line: "rent",
      status: "choose_source",
      source: "accounts_and_business",
      fix: "sources",
    };
    expect(reasonFor(m, { manage: true, whole: true })).toBe("accountsBusiness");
    expect(reasonFor(m, { manage: false, whole: false })).toBe("accountsBusinessAsk");
  });
  it("a cost of the whole business that the accounts of properties have too names those without an answer", () => {
    const row = (location_id: string | null, line: string, source: string, status = "ok") => ({
      location_id,
      area: "shared",
      line,
      status,
      source,
    });
    const rows = [
      row(null, "stock_food", "business_and_accounts", "choose_source"),
      row("a", "stock_drink", "accounts"),
      row("b", "stock_food", "accounts"),
      row("c", "stock_food", "bills"),
      row("a", "rent", "accounts"),
    ];
    const list = (state: Record<string, "both" | "used">) =>
      missingByProperty(rows, (place) => state[place] ?? "used").get(null);
    const [m] = list({})!;
    expect(m).toMatchObject({ line: "stock_food", fix: "sources", places: ["a", "b"] });
    expect(list({ a: "both" })![0].places).toEqual(["b"]);
    expect(reasonFor(m, { manage: true, whole: true })).toBe("businessAccounts");
    expect(reasonFor(m, { manage: false, whole: true })).toBe("businessAccountsAsk");
    // Pay is answered by somebody who can see it.
    const pay = { ...m, line: "wages" as const };
    expect(reasonFor(pay, { manage: true, whole: true, match: true })).toBe("businessAccounts");
    expect(reasonFor(pay, { manage: true, whole: true, match: false })).toBe("businessAccountsPay");
    expect(reasonFor(pay, { manage: false, whole: true })).toBe("businessAccountsPay");
    // It is not a month that comes from accounts of the whole business.
    expect(usesAccounts(rows, null)).toBe(false);
  });

  it("says nothing about pay that is hidden: it is not missing", () => {
    expect(
      missingByProperty([
        row({ line: "wages", area: "all", status: "hidden", source: "no_wage_totals" }),
      ]).size,
    ).toBe(0);
  });

  it("sends each gap to the screen that closes it", () => {
    const fixOf = (over: Partial<MonthRow>) => missingByProperty([row(over)]).get("a")?.[0].fix;
    expect(fixOf({ line: "sales_other", source: "not_entered" })).toBe("sales");
    // chosen: takings. Typing a month here would be refused.
    expect(fixOf({ line: "sales_other", source: "takings" })).toBe("takings");
    expect(fixOf({ line: "sales_events", source: "events" })).toBe("events");
    expect(fixOf({ line: "sales_spa", source: "spa_not_completed" })).toBe("spa");
    expect(fixOf({ line: "stock_food", source: "stock" })).toBe("stock");
    // Stock counts it and has nothing: a bill would be refused.
    expect(fixOf({ line: "stock_food", source: "stock_not_entered" })).toBe("stock");
    expect(fixOf({ line: "stock_food", source: "not_entered" })).toBe("costs");
    expect(fixOf({ line: "repairs", source: "maintenance" })).toBe("maintenance");
    expect(fixOf({ line: "repairs", source: "maintenance", status: "not_connected" })).toBe(
      "sources",
    );
    // Hours with no pay rate are corrected in Pay; anything else about pay in the set-up.
    expect(fixOf({ line: "wages", source: "clock_no_department" })).toBe("pay");
    expect(fixOf({ line: "energy" })).toBe("costs");
    expect(fixOf({ line: "wages" })).toBe("sources");
  });

  it("a cost the business pays for the property is entered once, for the whole business", () => {
    const held = (place: string, line: string) =>
      place === "a" && line === "rent" ? "business_wide" : "used";
    const list = missingByProperty([row({}), row({ line: "energy" })], held).get("a");
    expect(list).toMatchObject([
      { line: "energy", fix: "costs" },
      { line: "rent", fix: "business" },
    ]);
  });

  it("asks for depreciation, interest and tax until the business or every property has answered", () => {
    const answer = (location_id: string | null, line: string, status = "ok") =>
      row({ location_id, line, status, source: "not_used" });
    const rest = [answer(null, "interest_paid"), answer(null, "tax")];
    const ask = (...rows: MonthRow[]) =>
      unanswered([...rest, ...rows], ["a", "b"]).map((m) => [m.line, m.places]);
    expect(ask()).toEqual([["depreciation", undefined]]);
    // "Not used" at one of two properties says nothing about the other.
    expect(ask(answer("a", "depreciation"))).toEqual([["depreciation", ["b"]]]);
    expect(ask(answer("a", "depreciation"), answer("b", "depreciation"))).toEqual([]);
    expect(ask(answer(null, "depreciation"))).toEqual([]);
    expect(ask(answer("a", "depreciation"), answer("b", "depreciation", "missing"))).toEqual([
      ["depreciation", ["b"]],
    ]);
    // A property that is not in use that month is not waited for.
    expect(unanswered([...rest, answer("a", "depreciation")], ["a"])).toEqual([]);
  });

  it("only somebody who can open the set-up is told to use it", () => {
    const text = messages.finance.start.why as Record<string, string>;
    const lines: Partial<MonthRow>[] = [
      { line: "energy" },
      { line: "wages" },
      { line: "repairs", status: "not_connected", source: "maintenance" },
      { line: "sales_rooms", status: "choose_source", source: "typed_and_takings" },
      { line: "sales_rooms", source: "takings" },
    ];
    const gaps = [
      ...lines.map((x) => missingByProperty([row(x)]).get("a")![0]),
      ...unanswered([], ["a"]),
      ...unanswered([row({ line: "tax", status: "ok" })], ["a", "b"]),
    ];
    for (const gap of gaps) {
      expect(text[reasonFor(gap, { manage: true, whole: true })]).toBeTruthy();
      const words = text[reasonFor(gap, { manage: false, whole: true })];
      expect(words).toBeTruthy();
      expect(words).not.toMatch(/set-up|say it isn't used|^Choose|\. Choose/);
    }
  });

  it("asks only for days whose sales are not already missing for the whole month", () => {
    const gaps = missingByProperty([row({ line: "sales_rooms", source: "takings" })]).get("a");
    const days = [
      { day: "2026-11-03", sales: ["sales_rooms"] },
      { day: "2026-11-04", sales: ["sales_rooms", "sales_other"] },
    ];
    expect(daysToAsk(days, gaps)).toEqual(["2026-11-04"]);
    expect(daysToAsk(days, undefined)).toEqual(["2026-11-03", "2026-11-04"]);
  });

  it("employer costs follow wages, so they are listed only without them", () => {
    const lines = (...x: string[]) =>
      missingByProperty(x.map((line) => row({ line, source: "clock" })))
        .get("a")
        ?.map((m) => m.line);
    expect(lines("employer_costs", "wages", "agency")).toEqual(["wages", "agency"]);
    expect(lines("employer_costs")).toEqual(["employer_costs"]);
  });

  it("keeps a row of the business itself, and counts choose_source over missing", () => {
    const list = missingByProperty([
      row({ location_id: null, line: "wages", status: "missing" }),
      row({ location_id: null, line: "wages", status: "choose_source", source: "bills_and_clock" }),
    ]);
    expect(list.get(null)).toMatchObject([{ status: "choose_source" }]);
  });
});
