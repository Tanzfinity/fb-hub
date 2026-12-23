import { describe, expect, it } from "vitest";
import { onlineSettingsSchema } from "./settings";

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
