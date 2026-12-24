import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Box } from "./box";

describe("Box", () => {
  it("is a region named by its title and shows its count", () => {
    const html = renderToStaticMarkup(
      <Box title="Open jobs" count={7} strip="peach">
        <p>x</p>
      </Box>,
    );
    const id = /<section aria-labelledby="([^"]+)"/.exec(html)?.[1];
    expect(html).toContain(`<h2 id="${id}"`);
    expect(html).toMatch(/Open jobs<\/h2><span[^>]*>7<\/span>/);
    expect(html).toContain("bg-box-peach");
  });

  it("without a strip has a plain title row", () => {
    const html = renderToStaticMarkup(<Box title="Rota">x</Box>);
    expect(html).not.toContain("bg-box-");
    expect(html).toContain("border-b");
  });

  it("shows a count of 0, and an action and a footer when given", () => {
    const html = renderToStaticMarkup(
      <Box title="Late" count={0} action={<a href="/a">All</a>} footer={<a href="/b">More</a>}>
        x
      </Box>,
    );
    expect(html).toMatch(/>0<\/span>/);
    expect(html.indexOf("/a")).toBeLessThan(html.indexOf("/b"));
  });
});
