import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import { groupByDates, LEAVING_REASONS } from "./leaving";

const TODAY = "2026-12-29";
const person = (id: string, starts: string | null, ends: string | null, status = "active") => ({
  membership_id: id,
  full_name: id,
  status,
  starts_on: starts,
  ends_on: ends,
  reason: null,
});

describe("groupByDates", () => {
  it("puts each person in one list, soonest or latest first", () => {
    const g = groupByDates(
      [
        person("long", "2020-01-01", null),
        person("new", "2026-12-01", null),
        person("soon", "2027-01-10", null),
        person("last day today", "2026-12-20", TODAY),
        person("leaving later", null, "2027-02-01"),
        person("left", "2026-12-01", "2026-12-28", "suspended"),
        person("ended early", null, TODAY, "suspended"),
        person("old start", "2026-09-29", null),
      ],
      TODAY,
    );
    expect(g.joined.map((p) => p.membership_id)).toEqual(["soon", "new"]);
    expect(g.leaving.map((p) => p.membership_id)).toEqual(["last day today", "leaving later"]);
    expect(g.left.map((p) => p.membership_id)).toEqual(["ended early", "left"]);
  });
});

describe("the reasons", () => {
  it("have words, one of them for not saying, and none about health", () => {
    const words = messages.settings.people.leavingReasons as Record<string, string>;
    expect(Object.keys(words).sort()).toEqual([...LEAVING_REASONS].sort());
    expect(words.not_recorded).toBe("Prefer not to record");
    expect(Object.values(words).join(" ")).not.toMatch(/health|sick|ill|medical|pregnan/i);
  });
});
