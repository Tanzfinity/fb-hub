import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ListRow } from "./list-row";
import { FACT_UNDER, FactRows } from "./open-row";

const row = (phoneFit?: boolean) =>
  renderToStaticMarkup(
    <ListRow
      phoneFit={phoneFit}
      fullTitle
      title="Version 3"
      meta="Made 26/12/2026"
      status={{ label: "Booking changed", tone: "warning" }}
    />,
  );

describe("a list row on a phone", () => {
  it("puts its status under the text only where a page asks for it", () => {
    expect(row()).not.toMatch(/flex-wrap|basis-40/);
    expect(row(true)).toMatch(/flex-wrap gap-y-1 md:flex-nowrap/);
    expect(row(true)).toMatch(/basis-40 md:basis-0/);
  });

  it("keeps words given as `trailing` beside the text on a computer and lets them go under it on a phone", () => {
    const html = renderToStaticMarkup(
      <ListRow phoneFit fullTitle title="Flour" trailing={<span>12 bags · Low</span>} />,
    );
    expect(html).toMatch(/flex-wrap gap-y-1 md:flex-nowrap/);
    expect(html).toMatch(/basis-40 md:basis-0/);
  });

  it("keeps the words and their order", () => {
    const words = (html: string) => html.replace(/<[^>]+>/g, "|");
    expect(words(row(true))).toBe(words(row()));
  });
});

describe("facts that go under their names on a phone", () => {
  it("wrap below 768 px only", () => {
    expect(FACT_UNDER.split(" ").every((c) => c.startsWith("max-md:"))).toBe(true);
    const facts = [{ label: "Email", value: "a@b.test" }];
    const html = renderToStaticMarkup(<FactRows phoneFit className={FACT_UNDER} facts={facts} />);
    expect(html).toContain("max-md:[&amp;&gt;div]:flex-wrap");
  });
});

describe("the detail pages' own facts", () => {
  const pages = [
    "audits/runs/[runId]",
    "tasks/[taskId]",
    "issues/[issueId]",
    "maintenance/[jobId]",
    "maintenance/equipment/[assetId]",
  ];
  it.each(pages)("%s puts a long fact under its name on a phone", (page) => {
    const source = readFileSync(`src/app/app/[orgSlug]/${page}/page.tsx`, "utf8");
    const all = source.match(/<FactRows\b[^]*?facts=/g) ?? [];
    expect(all.length).toBeGreaterThan(0);
    for (const use of all) expect(use).toMatch(/phoneFit\s+className=\{(cn\()?FACT_UNDER\b/);
  });
});
