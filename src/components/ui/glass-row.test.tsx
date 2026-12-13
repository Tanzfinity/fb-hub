import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Wrench } from "lucide-react";
import { GlassRow, GlassRows } from "./glass-row";

describe("GlassRow", () => {
  it("is a 44px link with the icon disc, title, meta and badge", () => {
    const html = renderToStaticMarkup(
      <GlassRows>
        <GlassRow
          href="/app/x/maintenance/1"
          icon={Wrench}
          title="Fix the door"
          meta="Kitchen · due 14/12/2026"
          status={{ label: "Urgent", tone: "danger" }}
        />
      </GlassRows>,
    );
    expect(html).toMatch(/^<ul/);
    expect(html).toContain('href="/app/x/maintenance/1"');
    expect(html).toContain("min-h-11");
    expect(html).toContain("bg-(image:--band)");
    expect(html).toContain("Fix the door");
    expect(html).toContain("Kitchen · due 14/12/2026");
    expect(html).toContain("Urgent");
  });

  it("leaves out the meta line and badge when not given", () => {
    const html = renderToStaticMarkup(<GlassRow href="/a" icon={Wrench} title="T" />);
    expect(html).not.toContain("text-muted-foreground");
    expect(html).not.toContain("Urgent");
  });
});
