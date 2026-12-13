import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GlassPanel } from "./glass-panel";

describe("GlassPanel", () => {
  it("is a region named by its title, with the kicker and count", () => {
    const html = renderToStaticMarkup(
      <GlassPanel kicker="Coming up today" title="Your next steps" count={5}>
        <p>row</p>
      </GlassPanel>,
    );
    expect(html).toMatch(/<section [^>]*aria-labelledby="([^"]+)"/);
    const id = html.match(/aria-labelledby="([^"]+)"/)![1];
    expect(html).toContain(`id="${id}"`);
    expect(html).toMatch(new RegExp(`id="${id}"[^>]*>Your next steps<`));
    expect(html).toContain("Coming up today");
    expect(html).toMatch(/data-glass-count[^>]*>5</);
  });

  it("uses the clear-glass tokens and no coloured glow", () => {
    const html = renderToStaticMarkup(<GlassPanel title="T">x</GlassPanel>);
    expect(html).toContain("bg-(image:--panel-glass-fill)");
    expect(html).toContain("shadow-(--panel-glass-shadow)");
    expect(html).toContain("backdrop-blur-[16px]");
    expect(html).not.toContain("radial-gradient");
  });

  it("shows the footer after the rows", () => {
    const html = renderToStaticMarkup(
      <GlassPanel title="T" footer={<a href="/x">See more</a>}>
        <p>row</p>
      </GlassPanel>,
    );
    expect(html.indexOf("row")).toBeLessThan(html.indexOf("See more"));
  });
});
