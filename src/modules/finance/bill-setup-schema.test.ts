import { describe, expect, it } from "vitest";
import { billSetupSchema } from "./bill-setup-schema";

const [gm, admin, owner] = ["a", "b", "c"];
const form = { small: "", askOver: "", remind: "14" };

describe("Bills set-up", () => {
  it("reads one limit for each role", () => {
    expect(
      billSetupSchema.parse({
        ...form,
        on: "on",
        from: "2027-01-01",
        needsPhoto: "on",
        small: "50",
        [`may:${gm}`]: "upto",
        [`upto:${gm}`]: "500",
        [`may:${admin}`]: "no",
        [`upto:${admin}`]: "900",
        [`may:${owner}`]: "any",
      }),
    ).toEqual({
      approve_from: "2027-01-01",
      small_pence: 5_000,
      needs_photo: true,
      ask_over_pence: 0,
      remind_days: 14,
      limits: [
        { role_id: gm, allowed: true, max_pence: 50_000 },
        { role_id: admin, allowed: false, max_pence: null },
        { role_id: owner, allowed: true, max_pence: null },
      ],
    });
  });
  it("leaves the photo choice alone while approval is off", () => {
    const off = billSetupSchema.parse({ ...form, from: "2027-01-01" });
    expect(off).not.toHaveProperty("needs_photo");
    expect(off).toMatchObject({ approve_from: null, small_pence: null, limits: [] });
  });
  it.each([
    [{ on: "on", from: "" }, "billFrom"],
    [{ [`may:${gm}`]: "upto", [`upto:${gm}`]: "" }, "billLimit"],
    [{ [`may:${gm}`]: "upto", [`upto:${gm}`]: "0" }, "billLimit"],
    [{ small: "x" }, "billSmall"],
    [{ askOver: "-1" }, "billAskOver"],
    [{ remind: "61" }, "billRemind"],
    [{ remind: "" }, "billRemind"],
  ])("refuses %j", (more, message) => {
    expect(billSetupSchema.safeParse({ ...form, ...more }).error?.issues[0].message).toBe(message);
  });
});
