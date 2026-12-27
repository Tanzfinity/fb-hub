import { describe, expect, it } from "vitest";
import { closeSetupSchema, tillSchema } from "./close-schemas";

const location = "11111111-1111-4111-8111-111111111111";
const words = (r: { success: boolean; error?: { issues: { message: string }[] } }) =>
  r.error?.issues.map((i) => i.message);

describe("closeSetupSchema", () => {
  const read = (v: Record<string, string>) => closeSetupSchema.safeParse({ location, ...v });

  it("sends only what the question asked", () => {
    expect(read({ what: "use", use: "yes", from: "2026-12-28" }).data?.payload).toEqual({
      from_day: "2026-12-28",
    });
    expect(read({ what: "second", second: "no" }).data?.payload).toEqual({ second_person: false });
    expect(read({ what: "hide", hide: "yes" }).data?.payload).toEqual({ hide_report: true });
    expect(read({ what: "window", window: "0" }).data?.payload).toEqual({ count_window_days: 0 });
  });

  it("turns daily close off without a date", () => {
    expect(read({ what: "use", use: "no", from: "" }).data?.payload).toEqual({ from_day: null });
  });

  it("asks for the date when it is switched on", () => {
    expect(words(read({ what: "use", use: "yes", from: "" }))).toEqual(["closeFrom"]);
  });

  it("reads an empty amount as any difference", () => {
    expect(read({ what: "reason", over: "" }).data?.payload).toEqual({ reason_over_pence: 0 });
    expect(read({ what: "reason", over: "5" }).data?.payload).toEqual({ reason_over_pence: 500 });
    expect(words(read({ what: "reason", over: "-1" }))).toEqual(["closeOver"]);
  });

  it("keeps the ticked payment types, and none when none is ticked", () => {
    expect(read({ what: "types", bank: "on", other: "on" }).data?.payload).toEqual({
      pay_types: ["bank", "other"],
    });
    expect(read({ what: "types" }).data?.payload).toEqual({ pay_types: [] });
  });

  it("refuses a question it does not know", () => {
    expect(read({ what: "anything" }).success).toBe(false);
    expect(read({ what: "window", window: "8" }).success).toBe(false);
  });
});

describe("tillSchema", () => {
  it("takes a name and a float", () => {
    expect(
      tillSchema.parse({ location, id: "", name: " Bar till ", float: "150", archived: undefined }),
    ).toEqual({ location, id: null, name: "Bar till", float: 15000, archived: false });
  });
  it("reads an empty float as none", () => {
    expect(tillSchema.parse({ location, name: "Desk", float: "" }).float).toBe(0);
  });
  it("names the part to correct", () => {
    expect(words(tillSchema.safeParse({ location, name: "B", float: "150" }))).toEqual([
      "tillName",
    ]);
    expect(words(tillSchema.safeParse({ location, name: "Bar", float: "lots" }))).toEqual([
      "tillFloat",
    ]);
  });
});
