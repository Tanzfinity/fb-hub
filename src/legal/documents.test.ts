import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { legalSlugs, publishedText } = await import("./documents");
const { company, legalTokens } = await import("./company");

const read = (slug: string) =>
  readFileSync(path.join(process.cwd(), "docs", "legal", "drafts", `${slug}.md`), "utf8");

describe("published legal pages", () => {
  it("never publish the drafting notes", () => {
    const text = publishedText(
      "# Title\n\nBody\n\n---\n\n## Drafting notes (remove before publishing)\n\nSecret",
    );
    expect(text).toBe("# Title\n\nBody");
  });

  for (const slug of legalSlugs) {
    it(`${slug}: is ready to publish`, () => {
      const text = publishedText(read(slug));
      expect(text, slug).toMatch(/^> \*\*Pilot version/m);
      expect(text).not.toMatch(/drafting notes/i);
      expect(text).not.toMatch(/\bTO BUILD\b|\bDRAFT\b/);
      // No unfilled placeholders such as [COMPANY NUMBER]; only the known {{TOKENS}}.
      expect(text.match(/\[[A-Z][A-Z0-9 £:,./'&—-]{2,}\]/g) ?? [], slug).toEqual([]);
      for (const m of text.matchAll(/\{\{([A-Z_]+)\}\}/g))
        expect(legalTokens, slug).toHaveProperty(m[1]);
      // Links to other legal pages point at pages that exist.
      for (const m of text.matchAll(/\]\((\/legal\/[a-z-]+)\)/g))
        expect(
          legalSlugs.map((s) => `/legal/${s}`),
          `${slug} → ${m[1]}`,
        ).toContain(m[1]);
    });
  }
});

describe("before the company is registered", () => {
  // Owner, 25/12/2026: Tanzfinity LTD is not registered yet. Remove this once it is (LAUNCH_REMINDERS §1a).
  for (const slug of legalSlugs)
    it.skipIf(company.legalName)(`${slug}: does not claim a registered company`, () => {
      expect(publishedText(read(slug)), slug).not.toMatch(
        /tanzfinity|\{\{COMPANY_NUMBER\}\}|registered (in England|office|company)|limited by shares|companies house|private company/i,
      );
    });
});

describe("company details still missing", () => {
  // They are left out of the website, so only this list says they are needed.
  it("are open items in the launch reminders", () => {
    const reminders = readFileSync(path.join(process.cwd(), "docs", "LAUNCH_REMINDERS.md"), "utf8");
    const labels = {
      legalName: "Company name",
      email: "Contact email",
      telephone: "Telephone number",
      companyNumber: "Company number",
      icoNumber: "ICO registration number",
    };
    for (const [key, label] of Object.entries(labels))
      if (!company[key as keyof typeof labels])
        expect(reminders).toContain(`- [ ] **${label}** (required before launch)`);
  });
});

describe("legal links used in the app", () => {
  it("point to published pages", async () => {
    const { legalPaths } = await import("./links");
    for (const href of Object.values(legalPaths)) {
      if (href === "/legal") continue;
      expect(legalSlugs as readonly string[]).toContain(href.replace("/legal/", ""));
    }
  });
});
