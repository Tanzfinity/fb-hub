import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LegalMarkdown } from "./legal-markdown";

const none = { EMAIL: null, TELEPHONE: null, COMPANY_NUMBER: null, ICO_NUMBER: null };
const all = { EMAIL: "a@example.com", TELEPHONE: "000", COMPANY_NUMBER: "N1", ICO_NUMBER: "Z1" };
const draw = (source: string, tokens: Record<string, string | null>) =>
  renderToStaticMarkup(<LegalMarkdown source={source} tokens={tokens} missing="(missing)" />);

const table = `| Purpose | How |
|---|---|
| Company number | {{COMPANY_NUMBER}} (registered at Companies House) |
| Enquiries | Email: {{EMAIL}} |
| Registration | Registered with the Information Commission, registration number {{ICO_NUMBER}} |
| Post | Inglewood |
| Complaints | See our procedure or email {{EMAIL}} |`;
const list = `- email: {{EMAIL}}
- **telephone:** {{TELEPHONE}} (09:00–17:00 UK time); or
- **post:** Inglewood`;

describe("LegalMarkdown with company details still missing", () => {
  it("leaves out a table row that only gives the missing detail", () => {
    const html = draw(table, none);
    expect(html.match(/<tr/g)).toHaveLength(3); // the heading, Post and Complaints
    expect(html).not.toMatch(/Company number|Enquiries|Registration/);
    expect(html).toContain("Inglewood");
  });

  it("leaves out a list line that only gives the missing detail", () => {
    const html = draw(list, none);
    expect(html.match(/<li/g)).toHaveLength(1);
    expect(html).not.toMatch(/email|telephone|missing/);
  });

  it("never changes a sentence: the gap stays marked", () => {
    expect(draw(table, none)).toContain("See our procedure or email (missing)");
    expect(draw("Write to {{EMAIL}}.", none)).toContain("Write to (missing).");
    expect(draw("- email {{EMAIL}};\n- write to us; or\n- call {{TELEPHONE}}.", none)).toContain(
      "call (missing).",
    );
  });

  it("shows every line once the details are filled in", () => {
    const html = draw(`${table}\n\n${list}`, all);
    expect(html.match(/<tr/g)).toHaveLength(6);
    expect(html.match(/<li/g)).toHaveLength(3);
    expect(html).toContain("N1 (registered at Companies House)");
    expect(html).toContain("Email: a@example.com");
    expect(html).not.toContain("missing");
  });
});
