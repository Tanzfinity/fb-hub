import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import { formatPence } from "@/core/money";
import messages from "@/messages/en-GB.json";

const t = createTranslator({ locale: "en-GB", messages, namespace: "hr.checks" });
const tc = t as unknown as (k: string, v?: Record<string, string | number>) => string;

describe("minimum wage check messages", () => {
  it("formats pence as pounds", () => {
    expect(formatPence(1271)).toBe("£12.71");
    expect(formatPence(800)).toBe("£8.00");
  });

  it("names the minimum and the first day", () => {
    const v = { minimum: formatPence(1271), date: "06/04/2026" };
    expect(tc("below_minimum", v)).toBe(
      "paid below the minimum wage for their age (£12.71 an hour) from 06/04/2026",
    );
    expect(tc("min_wage_no_dob", v)).toBe(
      "add a date of birth to check the minimum wage (rate below £12.71 an hour from 06/04/2026)",
    );
    expect(tc("apprentice_year", v)).toBe(
      "check the apprenticeship year: below £12.71 an hour from 06/04/2026 unless in the first year",
    );
  });

  it("has the not-legal-advice line", () => {
    expect(t("notLegalAdvice")).toMatch(/not legal advice/);
  });
});
