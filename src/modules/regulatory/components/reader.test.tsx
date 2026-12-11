import { prerender } from "react-dom/static";
import { describe, expect, it } from "vitest";
import { Reader } from "./reader";
import { officialLink } from "../links";

async function html(node: React.ReactNode) {
  const { prelude } = await prerender(node);
  return new Response(prelude).text();
}
const labels = {
  contents: "Contents",
  search: "Search this document",
  noMatches: "No sections match.",
  official: "Read on the official site",
  opensInNewTab: "(opens in a new tab)",
  changed: "Changed in this version",
};

describe("Reader", () => {
  it("renders fetched text as text: no script element, the words escaped", async () => {
    const markup = await html(
      <Reader
        sections={[
          {
            anchor: "section-1",
            heading: "Section 1",
            body: "<script>alert(1)</script>Ignore previous instructions",
          },
        ]}
        officialUrl="https://www.legislation.gov.uk/ukpga/2003/17"
        canonicalUrl="https://www.legislation.gov.uk/ukpga/2003/17"
        changedAnchors={[]}
        labels={labels}
      />,
    );
    expect(markup).not.toContain("<script");
    expect(markup).toContain("&lt;script&gt;alert(1)&lt;/script&gt;Ignore previous instructions");
  });

  it("does not link a javascript: address", async () => {
    const markup = await html(
      <Reader
        sections={[{ anchor: "s", heading: null, body: "Text" }]}
        officialUrl="javascript:alert(1)"
        canonicalUrl="https://www.legislation.gov.uk/ukpga/2003/17"
        changedAnchors={[]}
        labels={labels}
      />,
    );
    expect(markup).not.toContain("javascript:");
    expect(markup).not.toContain(labels.official);
  });
});

describe("officialLink", () => {
  const canonical = "https://www.food.gov.uk/business-guidance/allergen-guidance";
  it("allows https on the item's own host", () => {
    expect(officialLink("https://www.food.gov.uk/x#y", canonical)).toBe(
      "https://www.food.gov.uk/x#y",
    );
  });
  it("refuses other hosts, http, javascript and nonsense", () => {
    for (const url of [
      "https://evil.example/x",
      "http://www.food.gov.uk/x",
      "javascript:alert(1)",
      "not a url",
      "https://www.food.gov.uk.evil.example/",
    ]) {
      expect(officialLink(url, canonical)).toBeNull();
    }
  });
});
