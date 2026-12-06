import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SearchField } from "./search-field";

describe("SearchField", () => {
  it("renders a labelled search input with a hidden icon", () => {
    const html = renderToStaticMarkup(<SearchField id="q" label="Search people" />);
    expect(html).toMatch(/<label[^>]*for="q"[^>]*>Search people<\/label>/);
    expect(html).toMatch(/<input[^>]*type="search"/);
    expect(html).toMatch(/<input[^>]*id="q"/);
    expect(html).toMatch(/<svg[^>]*aria-hidden="true"/);
    expect(html).not.toContain("sr-only");
  });

  it("hides the label visually when asked", () => {
    const html = renderToStaticMarkup(<SearchField id="q" label="Search" hideLabel />);
    expect(html).toContain("sr-only");
  });
});
