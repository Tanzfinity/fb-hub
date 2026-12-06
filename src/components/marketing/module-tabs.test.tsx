import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ModuleTabs } from "./module-tabs";

const sampleGroups = ["a", "b", "c", "d", "e"].map((id, g) => ({
  id,
  label: `Group ${id}`,
  items: [
    { title: `Title ${id}1`, body: `Body ${id}1` },
    { title: `Title ${id}2`, body: `Body ${id}2` },
  ].slice(0, g === 0 ? 2 : 1),
}));

describe("ModuleTabs server markup", () => {
  const html = renderToStaticMarkup(<ModuleTabs groups={sampleGroups} ariaLabel="Five jobs" />);

  it("shows every group (no JS) with correct tab roles", () => {
    expect((html.match(/role="tabpanel"/g) ?? []).length).toBe(5);
    expect(html).not.toMatch(/role="tabpanel"[^>]*hidden/);
    expect((html.match(/role="tab"/g) ?? []).length).toBe(5);
    expect((html.match(/role="tabpanel"[^>]*tabindex="0"/g) ?? []).length).toBe(5);
    expect(html).toMatch(/role="tab"[^>]*aria-selected="true"[^>]*tabindex="0"/);
    expect((html.match(/tabindex="-1"/g) ?? []).length).toBe(4);
    expect(html).toContain('aria-label="Five jobs"');
  });

  it("labels each panel by its tab and shows a heading per group", () => {
    expect(html).toMatch(/role="tabpanel"[^>]*aria-labelledby="module-tab-a"/);
    expect(html).toMatch(/aria-controls="module-panel-a"/);
    expect(html).toContain("<h3");
    expect(html).toContain("Group c");
  });

  it("numbers rows continuously from 01", () => {
    expect(html).toContain(">01<");
    expect(html).toContain(">02<");
    expect(html).toContain(">06<");
    expect(html).not.toContain(">07<");
  });
});
