import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OverviewScene } from "./overview-scene";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("OverviewScene", () => {
  it("scene is decorative", () => {
    const html = renderToStaticMarkup(<OverviewScene />);
    expect(html).toMatch(/^<svg[^>]*aria-hidden="true"/);
    expect(html).not.toContain("<title");
    expect(html).not.toContain("<animate");
    expect(html).not.toContain("animate-");
  });

  it("draws with the scene tokens, never raw colours", () => {
    const html = renderToStaticMarkup(<OverviewScene />);
    for (const token of ["sky-1", "sky-2", "hill-far", "hill-near", "lake"])
      expect(html).toContain(`var(--scene-${token})`);
    expect(html).not.toMatch(/#[0-9a-f]{3,6}\b/i);
  });

  it("can be pinned to the light or dark board values", () => {
    expect(renderToStaticMarkup(<OverviewScene theme="dark" />)).toContain("scene-dark");
    expect(renderToStaticMarkup(<OverviewScene theme="light" />)).toContain("scene-light");
    const auto = renderToStaticMarkup(<OverviewScene />);
    expect(auto).not.toContain("scene-dark");
    expect(auto).not.toContain("scene-light");
  });

  it("scene is only imported by the dashboard header", () => {
    const src = join(process.cwd(), "src");
    const importers = files(src)
      .filter((f) => !f.endsWith("overview-scene.test.tsx") && !f.endsWith("overview-scene.tsx"))
      .filter((f) => /from\s+["'][^"']*overview-scene["']/.test(readFileSync(f, "utf8")))
      .map((f) => relative(src, f));
    expect(importers).toEqual(["app/app/[orgSlug]/_dashboard/header.tsx"]);
  });
});
