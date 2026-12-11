import { describe, expect, it } from "vitest";
import {
  candidateDecisionSchema,
  candidateSchema,
  factsSchema,
  verifySchema,
} from "./admin-schemas";

const id = "0b6f1c1e-6d0e-4c3c-9b8a-7a1d2c3e4f50";

describe("factsSchema", () => {
  it("keeps only the confirmed facts and turns an empty date into none", () => {
    const r = factsSchema.parse({
      docType: "guidance",
      effectiveFrom: "",
      jurisdictions: ["england", "wales"],
      categories: ["food_safety"],
      areas: ["safety"],
    });
    expect(r).toEqual({
      doc_type: "guidance",
      effective_from: null,
      jurisdictions: ["england", "wales"],
      categories: ["food_safety"],
      areas: ["safety"],
    });
  });
  it("refuses a nation, category or area outside the lists", () => {
    const ok = { docType: "guidance", jurisdictions: [], categories: [], areas: [] };
    expect(factsSchema.safeParse({ ...ok, jurisdictions: ["france"] }).success).toBe(false);
    expect(factsSchema.safeParse({ ...ok, categories: ["tax"] }).success).toBe(false);
    expect(factsSchema.safeParse({ ...ok, areas: ["kitchen"] }).success).toBe(false);
    expect(factsSchema.safeParse({ ...ok, docType: "blog" }).success).toBe(false);
  });
  it("never carries a title or official text, even if a form sends one", () => {
    const r = factsSchema.parse({
      docType: "standard",
      jurisdictions: [],
      categories: [],
      areas: [],
      title: "Changed",
      text: "Typed text",
    });
    expect(r).not.toHaveProperty("title");
    expect(r).not.toHaveProperty("text");
  });
  it("refuses a date that is not a real day", () => {
    const ok = { docType: "guidance", jurisdictions: [], categories: [], areas: [] };
    expect(factsSchema.safeParse({ ...ok, effectiveFrom: "2026-02-30" }).success).toBe(false);
    expect(factsSchema.parse({ ...ok, effectiveFrom: "2027-04-01" }).effective_from).toBe(
      "2027-04-01",
    );
  });
});

describe("verifySchema", () => {
  it("accepts the three decisions and nothing else", () => {
    for (const decision of ["verified", "rejected", "needs_more"]) {
      expect(verifySchema.safeParse({ versionId: id, decision }).success).toBe(true);
    }
    expect(verifySchema.safeParse({ versionId: id, decision: "approved" }).success).toBe(false);
  });
  it("refuses notes over 4,000 characters", () => {
    expect(
      verifySchema.safeParse({ versionId: id, decision: "verified", notes: "x".repeat(4001) })
        .success,
    ).toBe(false);
  });
});

describe("candidateSchema", () => {
  const ok = {
    title: "Food hygiene for your business",
    officialUrl: "https://www.food.gov.uk/business-guidance/food-hygiene-for-your-business",
    authority: "Food Standards Agency",
    docType: "guidance",
    category: "food_safety",
    nations: ["england", "wales", "northern_ireland"],
    relevance: "Every food business must follow it.",
    evidence: "Official FSA guidance page.",
  };
  it("accepts an official https page", () => {
    expect(candidateSchema.safeParse(ok).success).toBe(true);
  });
  it("refuses a link that is not https", () => {
    for (const officialUrl of ["http://www.food.gov.uk/x", "javascript:alert(1)", "ftp://x"]) {
      expect(candidateSchema.safeParse({ ...ok, officialUrl }).success).toBe(false);
    }
  });
});

describe("candidateDecisionSchema", () => {
  it("accepts approved or rejected only", () => {
    expect(
      candidateDecisionSchema.safeParse({ candidateId: id, decision: "approved" }).success,
    ).toBe(true);
    expect(
      candidateDecisionSchema.safeParse({ candidateId: id, decision: "verified" }).success,
    ).toBe(false);
  });
});
