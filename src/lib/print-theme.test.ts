import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/*
 * Print and poster pages (the allergen chart, rota print, clock-in poster, event function
 * sheet) must print on white paper with dark text, even when the person uses the dark theme.
 * The dark token blocks are therefore screen-only, so in print the light `:root` values apply.
 */
const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

/** The chain of at-rule preludes that enclose position `at` in the stylesheet. */
function enclosingAtRules(at: number): string[] {
  const stack: string[] = [];
  let start = 0;
  for (let i = 0; i < at; i++) {
    if (css[i] === "{") {
      stack.push(css.slice(start, i).trim());
      start = i + 1;
    } else if (css[i] === "}") {
      stack.pop();
      start = i + 1;
    } else if (css[i] === ";") start = i + 1;
  }
  return stack.filter((p) => p.startsWith("@"));
}

function darkBlocks() {
  const found: { selector: string; at: number }[] = [];
  for (const m of css.matchAll(
    /(:root\[data-theme="dark"\][^{]*|:root:not\(\[data-theme="light"\]\)[^{]*)\{/g,
  ))
    found.push({ selector: m[1].trim(), at: m.index });
  return found;
}

describe("allergen chart print view keeps light colours in dark mode", () => {
  it("finds the dark theme blocks", () => {
    expect(darkBlocks().length).toBeGreaterThanOrEqual(4);
  });

  it.each(darkBlocks().map((b) => [b.selector, b.at] as const))(
    "%s applies on screens only",
    (_selector, at) => {
      const media = enclosingAtRules(at).filter((p) => p.startsWith("@media"));
      expect(media.some((p) => /@media\s+screen\b/.test(p))).toBe(true);
    },
  );

  it("the on-screen paper preview restates the light values exactly", () => {
    const vars = (body: string) =>
      new Map([...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
    const light = vars(/(?:^|\n):root\s*\{([^}]*)\}/.exec(css)![1]);
    const paper = vars(/\n\.paper\s*\{([^}]*)\}/.exec(css)![1]);
    for (const name of [
      "--surface",
      "--foreground",
      "--muted-foreground",
      "--border",
      "--danger",
      "--dept-teal",
      "--dept-slate",
    ])
      expect(paper.has(name), name).toBe(true);
    for (const [name, value] of paper) expect(value, name).toBe(light.get(name));
  });

  it.each([
    "src/app/app/[orgSlug]/events/[eventId]/sheet/page.tsx",
    "src/modules/events/components/issued-sheet.tsx",
    "src/app/app/[orgSlug]/allergens/chart/page.tsx",
    "src/app/app/[orgSlug]/rota/print/page.tsx",
    "src/app/app/[orgSlug]/rota/clocking/poster/page.tsx",
  ])(
    "event sheet print view stays light in dark mode: %s uses tokens only, so print gets the light ones",
    (file) => {
      const src = readFileSync(join(process.cwd(), file), "utf8");
      expect(src).not.toMatch(/\b(bg|text|border)-(white|black)\b/);
      expect(src).not.toMatch(/\bdark:/);
      expect(src).not.toMatch(/className="[^"]*#[0-9a-f]{3,6}/i);
    },
  );

  it("light tokens stay unconditional, so print gets them", () => {
    const first = css.search(/(^|\n):root\s*\{/);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(enclosingAtRules(first + 1)).toEqual([]);
  });
});
