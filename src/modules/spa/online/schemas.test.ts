import { describe, expect, it } from "vitest";
import { errorFrom, guestErrors, requestSchema, tokenSchema } from "./schemas";
import { slugSchema } from "@/core/visitor/schemas";

const guest = { name: "Sam Hill", email: "sam@example.com", phone: "020 7946 0001" };

describe("guest details", () => {
  it("accepts ordinary details and names the fields that are wrong", () => {
    expect(guestErrors(guest)).toEqual([]);
    expect(guestErrors({ name: " ", email: "sam@example", phone: "((((((((" })).toEqual([
      "name",
      "email",
      "phone",
    ]);
    expect(guestErrors({ ...guest, phone: "" })).toEqual(["phone"]);
  });
});

describe("addresses and links", () => {
  it("refuses anything that is not a page name or a private link", () => {
    expect(slugSchema.safeParse("oak-spa").success).toBe(true);
    for (const bad of ["", "Oak", "-oak", "a/b", "oak spa"]) {
      expect(slugSchema.safeParse(bad).success).toBe(false);
    }
    expect(tokenSchema.safeParse("a".repeat(43)).success).toBe(true);
    expect(tokenSchema.safeParse("a".repeat(42)).success).toBe(false);
  });
});

describe("requestSchema", () => {
  it("drops fields the form does not have", () => {
    const parsed = requestSchema.parse({
      ...guest,
      slug: "oak-spa",
      key: "t:3f0c0b0a-0000-4000-8000-000000000001",
      party: 1,
      startsAt: "2027-01-02T09:00:00+00:00",
      totalPence: 8000,
      challenge: "v1.1.a",
      signature: "s",
      solution: "12",
      notes: "Bad back",
    });
    expect(parsed).not.toHaveProperty("notes");
  });
});

describe("errorFrom", () => {
  it("turns database codes into the screen's words", () => {
    expect(errorFrom({ code: "SP410" })).toBe("gone");
    expect(errorFrom({ code: "SP429" })).toBe("busy");
    expect(errorFrom({ code: "SP404" })).toBe("closed");
    expect(errorFrom({ code: "SP409" })).toBe("price");
    expect(errorFrom({ code: "22023", message: "The form check did not pass." })).toBe("check");
    expect(errorFrom({ code: "22023", message: "The email address does not look right." })).toBe(
      "invalid",
    );
    expect(errorFrom({ code: "57014" })).toBe("generic");
  });
});
