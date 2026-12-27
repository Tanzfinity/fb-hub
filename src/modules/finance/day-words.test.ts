import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import { dayName, differenceWords, exact, shortDay, stopWords } from "./day-words";
import type { Say } from "./pl-words";

const t = createTranslator({
  locale: "en-GB",
  messages,
  namespace: "finance.close.day",
}) as unknown as Say;

describe("the words of a day", () => {
  it("shows pennies when there are any", () => {
    expect([625_000, 3_333, -750, 0].map(exact)).toEqual(["£6,250", "£33.33", "−£7.50", "£0"]);
  });

  it("names the weekday, also around the clock changes", () => {
    expect(dayName("2026-11-13")).toBe("Friday 13/11/2026");
    expect(shortDay("2026-03-29")).toBe("Sunday 29/03");
    expect(shortDay("2026-10-25")).toBe("Sunday 25/10");
  });

  it("says short, over, nothing, or not known", () => {
    expect([-1_000, 550, 0, null].map((p) => differenceWords(t, p))).toEqual([
      "£10 short",
      "£5.50 over",
      "£0",
      "Not known yet",
    ]);
  });

  it("has words for every stop of the database", () => {
    const codes =
      "sale spa_price choose vat split no_sales payment_undone no_tills no_count count cash_report card_report card_slip reason pay_type report_reason";
    for (const code of codes.split(" ")) {
      const words = stopWords(t, { code, name: "Bar till", stream: "rooms", kind: "voucher" });
      expect(words).toMatch(/^[A-Z].*[a-z]$/);
      expect(words).not.toContain("stops.");
    }
    expect(stopWords(t, { code: "vat", stream: "rooms" })).toBe("The VAT on rooms is missing");
    expect(stopWords(t, { code: "count", name: "Bar till" })).toBe("Bar till is not counted");
  });
});
