import { describe, expect, it } from "vitest";
import {
  isStripePage,
  onlineSettingsSchema,
  paySettingsSchema,
  shownPayMode,
  stripeState,
} from "./settings";

const form = {
  locationId: "3f0c0b0a-0000-4000-8000-000000000001",
  enabled: "on",
  slug: " Oak-Spa ",
  phone: "020 7946 0001",
  privacyUrl: "https://hotel.co.uk/privacy",
  daysAhead: "60",
  minNoticeHours: "24",
  cancelHours: "24",
  dailyLimit: "50",
  policy: "",
  accent: "#0a7266",
  theme: "light",
};
const bad = (change: object) =>
  onlineSettingsSchema.safeParse({ ...form, ...change }).error?.issues.map((i) => i.path[0]);

describe("online booking settings", () => {
  it("tidies a good form", () => {
    expect(onlineSettingsSchema.parse(form)).toMatchObject({
      enabled: true,
      autoConfirm: false,
      slug: "oak-spa",
      daysAhead: 60,
    });
  });
  it("names the field that is wrong", () => {
    expect(bad({ slug: "oak spa" })).toEqual(["slug"]);
    expect(bad({ slug: "manage" })).toEqual(["slug"]);
    expect(bad({ privacyUrl: "http://hotel.co.uk" })).toEqual(["privacyUrl"]);
    expect(bad({ phone: "call us" })).toEqual(["phone"]);
    expect(bad({ daysAhead: "181" })).toEqual(["daysAhead"]);
  });
});

describe("card payment settings", () => {
  it("suggests a card guarantee once Stripe is ready, and never changes a saved choice", () => {
    const unset = { online_pay: "none" as const, online_pay_set_at: null };
    const chosen = { online_pay: "none" as const, online_pay_set_at: "2026-12-23" };
    expect(shownPayMode("unfinished", unset)).toBe("none");
    expect(shownPayMode("ready", unset)).toBe("guarantee");
    expect(shownPayMode("ready", null)).toBe("guarantee");
    expect(shownPayMode("ready", chosen)).toBe("none");
  });

  it("knows how far the Stripe account has got", () => {
    expect(stripeState(null)).toBe("none");
    expect(stripeState({ charges_enabled: false })).toBe("unfinished");
    expect(stripeState({ charges_enabled: true })).toBe("ready");
  });

  it("limits the percentages", () => {
    const ok = {
      locationId: form.locationId,
      mode: "deposit",
      depositPercent: "25",
      feePercent: "50",
    };
    expect(paySettingsSchema.safeParse(ok).success).toBe(true);
    for (const change of [{ feePercent: "51" }, { depositPercent: "0" }, { mode: "all" }]) {
      expect(paySettingsSchema.safeParse({ ...ok, ...change }).success).toBe(false);
    }
  });

  it("opens Stripe's pages and no others", () => {
    expect(isStripePage("https://connect.stripe.com/setup/x")).toBe(true);
    for (const url of [
      "http://connect.stripe.com/x",
      "https://stripe.com.evil.test",
      "https://evilstripe.com/x",
      "javascript:1",
      null,
    ]) {
      expect(isStripePage(url)).toBe(false);
    }
  });
});
