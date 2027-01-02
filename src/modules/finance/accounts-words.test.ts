import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import { accountsWords, leftOutWords } from "./accounts-words";
import type { Say } from "./pl-words";

const t = createTranslator({
  locale: "en-GB",
  messages,
  namespace: "finance",
}) as unknown as Say;
const o = {
  place: null,
  from: "2026-11-01",
  to: "2026-11-01",
  now: { month: "2027-01-01", at: new Date("2027-01-02T12:00:00Z") },
};
const at = (read_at: string, over = {}) => ({
  location_id: null,
  month: "2026-11-01",
  read_at,
  live: true,
  ...over,
});

describe("where the figures of a file came from", () => {
  it("says when Xero was read, and that it is old or no longer read", () => {
    expect(accountsWords(t, [at("2027-01-02T05:42:00Z")], o)).toEqual([
      "Accounts from Xero, read 02/01/2027, 05:42.",
    ]);
    expect(accountsWords(t, [at("2026-12-20T05:42:00Z")], o)[0]).toMatch(/05:42\. Out of date\.$/);
    expect(accountsWords(t, [at("2026-12-20T05:42:00Z", { live: false })], o)[0]).toMatch(
      /No longer updated\.$/,
    );
  });
  it("says nothing for records of Taventra Hub or for another month, and says when it doesn't know", () => {
    expect(accountsWords(t, [], o)).toEqual([]);
    expect(accountsWords(t, [at("2027-01-02T05:42:00Z", { month: "2026-10-01" })], o)).toEqual([]);
    expect(accountsWords(t, null, o)).toHaveLength(1);
  });
});

describe("bills that are only in Xero", () => {
  const left = (month: string, bills: number | null = 2, location_id: string | null = "house") => ({
    location_id,
    month,
    bills,
  });
  const words = (list: ReturnType<typeof left>[] | null, place: string | null = null) =>
    leftOutWords(t, list, place);
  it("says for which months the profit is without them, each once", () => {
    const list = [left("2026-12-01"), left("2026-11-01"), left("2026-12-01", 2, null)];
    expect(words(list)).toBe(
      "Bills from November 2026, December 2026 are in Xero and not in these figures. Costs are too low here, and profit is too high, until you use the accounts from Xero, or type those bills in if you keep bills here again.",
    );
    expect(words([...list, left("2026-09-01"), left("2026-10-01")])).toMatch(
      /^Bills from September 2026 to December 2026 are/,
    );
    expect(words(list, "house")).toContain("November 2026, December 2026");
  });
  it("the budget page names the year that it compares with", () => {
    expect(leftOutWords(t, [left("2026-11-01")], null, "2026")).toMatch(
      /^Bills from November 2026 are in Xero and not in the figures of 2026\./,
    );
  });
  it("not read yet: they may be missing", () => {
    expect(words([left("2026-12-01", null)])).toMatch(/^The bills kept in Xero .*December 2026/);
    // what is known comes first
    expect(words([left("2026-11-01"), left("2026-12-01", null)])).toMatch(/^Bills from November/);
  });
  it("could not be asked: that is said, and never nothing", () => {
    expect(words(null)).toMatch(/couldn’t check/);
    expect(words(null, "kitchen")).toMatch(/profit is too high/);
    expect(leftOutWords(t, null, null, "2026")).toMatch(/couldn’t check .* figures of 2026 /);
  });
  it("nothing for another place, or when there are none", () => {
    expect(words([left("2026-12-01")], "kitchen")).toBeNull();
    expect(words([])).toBeNull();
  });
});
