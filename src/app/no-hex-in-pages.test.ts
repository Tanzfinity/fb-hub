import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { hexColoursIn } from "./no-hex-in-pages";

// Pages take their colours from the design tokens (docs/DESIGN_SYSTEM.md). These are the
// matches that were already there when the landing style began (13/12/2026); the test only
// blocks new ones. "#add" is a link to the rota's add-shift anchor, not a colour.
const ALLOWED = new Set([
  "src/app/app/[orgSlug]/rota/page.tsx #add",
  "src/app/app/[orgSlug]/rota/print/page.tsx #fff",
]);

function pages(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return pages(path);
    return e.name.endsWith(".tsx") && !e.name.endsWith(".test.tsx") ? [path] : [];
  });
}

describe("hexColoursIn", () => {
  it("finds three-, six- and eight-digit hex colours", () => {
    expect(hexColoursIn('className="text-[#14263d] bg-[#fff] border-[#ffffff57]"')).toEqual([
      "#14263d",
      "#fff",
      "#ffffff57",
    ]);
  });

  it("ignores ids and words that only start like hex", () => {
    expect(hexColoursIn('href="#main-content" id="#section" note="#1 item"')).toEqual([]);
  });
});

describe("app pages", () => {
  it("use no new hard-coded hex colours", () => {
    const root = process.cwd();
    const found = pages(join(root, "src/app/app")).flatMap((file) =>
      hexColoursIn(readFileSync(file, "utf8")).map((hex) => `${relative(root, file)} ${hex}`),
    );
    expect(found.filter((f) => !ALLOWED.has(f))).toEqual([]);
  });
});
