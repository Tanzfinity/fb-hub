import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EXAMPLE_TEMPLATES } from "@/modules/audits/constants";
import { POLICIES, STARTING_POINT, policyBody, policyDocument } from "./policies";
import { SOURCES } from "./sources";

const docs = join(process.cwd(), "docs/legal/hr-policies");
const official = /^https:\/\/www\.(gov\.uk|legislation\.gov\.uk|acas\.org\.uk)\//;

describe("the policy pack", () => {
  it("has eleven policies, each a starting point with sources", () => {
    expect(POLICIES).toHaveLength(11);
    expect(new Set(POLICIES.map((p) => p.key)).size).toBe(11);
    for (const p of POLICIES) {
      const body = policyBody(p);
      expect(body).toContain(STARTING_POINT);
      expect(body).toContain("## Where the rules come from");
      expect(body.length).toBeLessThan(50_000);
      expect(p.title.length).toBeLessThan(160);
    }
  });

  it("never promises that anything is compliant or guaranteed", () => {
    for (const p of POLICIES) expect(policyBody(p)).not.toMatch(/complian|guarantee/i);
    expect(JSON.stringify(EXAMPLE_TEMPLATES.people)).not.toMatch(/complian|guarantee/i);
  });

  it("uses only official sources", () => {
    for (const s of Object.values(SOURCES)) expect(s.url).toMatch(official);
  });

  it("is the same in docs/legal/hr-policies", () => {
    for (const p of POLICIES) {
      const file = join(docs, `${p.key.slice(3).replaceAll("_", "-")}.md`);
      // After changing a policy: WRITE_POLICY_DOCS=1 pnpm vitest run src/modules/hr/policy-pack
      if (process.env.WRITE_POLICY_DOCS) writeFileSync(file, policyDocument(p));
      expect(readFileSync(file, "utf8")).toBe(policyDocument(p));
    }
    expect(readdirSync(docs)).toHaveLength(11);
  });
});

describe("the HR audit", () => {
  const audit = EXAMPLE_TEMPLATES.people;
  it("has about 25 questions, each with an official source and room in the database", () => {
    expect(audit.category).toBe("people");
    expect(audit.questions.length).toBeGreaterThanOrEqual(24);
    expect(audit.questions.length).toBeLessThanOrEqual(28);
    for (const q of audit.questions) {
      expect(q.label.length).toBeLessThanOrEqual(300);
      expect(q.guidance!.length).toBeLessThanOrEqual(500);
      expect(q.guidance).toMatch(/Source: www\.(gov\.uk|legislation\.gov\.uk|acas\.org\.uk)\//);
    }
  });
});
