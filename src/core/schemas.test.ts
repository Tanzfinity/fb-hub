import { describe, expect, it } from "vitest";
import {
  acceptTermsSchema,
  createOrganisationSchema,
  jobPositionSchema,
  signUpSchema,
  toFieldErrors,
} from "./schemas";

describe("signUpSchema", () => {
  it("accepts a valid sign-up", () => {
    const result = signUpSchema.safeParse({
      fullName: "Sam Taylor",
      email: "  Sam@Example.co.uk ",
      password: "kitchen2026x",
    });
    expect(result.success).toBe(true);
    expect(result.data?.email).toBe("sam@example.co.uk");
  });

  it("rejects short or letter-only passwords", () => {
    const short = signUpSchema.safeParse({ fullName: "Sam", email: "a@b.co", password: "abc123" });
    expect(short.success).toBe(false);
    expect(toFieldErrors(short.error!).password).toBe("passwordLength");

    const noDigits = signUpSchema.safeParse({
      fullName: "Sam",
      email: "a@b.co",
      password: "onlyletterspassword",
    });
    expect(toFieldErrors(noDigits.error!).password).toBe("passwordComplexity");
  });

  it("rejects invalid emails", () => {
    const result = signUpSchema.safeParse({
      fullName: "Sam",
      email: "not-an-email",
      password: "kitchen2026x",
    });
    expect(toFieldErrors(result.error!).email).toBe("email");
  });
});

describe("createOrganisationSchema", () => {
  it("normalises the slug and accepts known business types", () => {
    const result = createOrganisationSchema.safeParse({
      name: "The Red Lion",
      slug: "The-Red-Lion",
      businessTypes: ["pub", "restaurant"],
    });
    expect(result.success).toBe(true);
    expect(result.data?.slug).toBe("the-red-lion");
  });

  it.each(["ab", "-red-lion", "red-lion-", "red lion", "red_lion"])("rejects slug %s", (slug) => {
    const result = createOrganisationSchema.safeParse({ name: "The Red Lion", slug });
    expect(result.success).toBe(false);
  });

  it("rejects unknown business types", () => {
    const result = createOrganisationSchema.safeParse({
      name: "The Red Lion",
      slug: "red-lion",
      businessTypes: ["nightclub"],
    });
    expect(result.success).toBe(false);
  });
});

describe("acceptTermsSchema", () => {
  it("needs the box ticked", () => {
    expect(acceptTermsSchema.safeParse({ acceptTerms: "on" }).success).toBe(true);
    const missing = acceptTermsSchema.safeParse({ acceptTerms: null });
    expect(missing.success).toBe(false);
    if (!missing.success)
      expect(toFieldErrors(missing.error)).toEqual({ acceptTerms: "termsRequired" });
    expect(acceptTermsSchema.safeParse({ acceptTerms: "yes" }).success).toBe(false);
  });
});

describe("jobPositionSchema", () => {
  it("trims the name and turns an empty department kind into null", () => {
    const r = jobPositionSchema.safeParse({ name: "  Sommelier ", departmentKind: "" });
    expect(r.success && r.data).toEqual({ name: "Sommelier", departmentKind: null });
  });
  it("keeps a known department kind", () => {
    const r = jobPositionSchema.safeParse({ name: "Barista", departmentKind: "bar" });
    expect(r.success && r.data.departmentKind).toBe("bar");
  });
  it("refuses a blank or over-long name and an unknown kind", () => {
    expect(jobPositionSchema.safeParse({ name: "  " }).success).toBe(false);
    expect(jobPositionSchema.safeParse({ name: "x".repeat(81) }).success).toBe(false);
    expect(jobPositionSchema.safeParse({ name: "Chef", departmentKind: "spa" }).success).toBe(
      false,
    );
  });
});
