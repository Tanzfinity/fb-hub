import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { contrastRatio, mixOver } from "@/lib/contrast";

/*
 * Rota shift cells (`rota-board.tsx`, `day-view.tsx`) carry the department colour as a 4px
 * left edge (`dept-edge`) and a 14% tint (`dept-tint`, colour-mix over the card surface).
 * Names and times are plain `--foreground` / `--muted-foreground` text on that tint, so they
 * must stay readable in both themes for every colour a business can pick.
 */
const root = process.cwd();
const css = readFileSync(join(root, "src/app/globals.css"), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

function block(selector: string): Map<string, string> {
  const m = new RegExp(`${selector}\\s*\\{([^}]*)\\}`).exec(css);
  if (!m) throw new Error(`No block for ${selector}`);
  return new Map([...m[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((x) => [x[1], x[2].trim()]));
}

const light = block("(?:^|\\n):root");
const themes = {
  light,
  dark: new Map([...light, ...block(':root\\[data-theme="dark"\\]')]),
};
const DEPTS = ["teal", "blue", "violet", "pink", "red", "orange", "amber", "green", "slate"];

/** The share of the department colour in `.dept-tint`, read from the stylesheet. */
const tintShare = (() => {
  const m =
    /\.dept-tint\s*\{[^}]*color-mix\(in srgb, var\(--dept[^%]*?\)\)\s*(\d+)%,\s*var\(--surface\)\)/.exec(
      css,
    );
  if (!m) throw new Error("dept-tint is not a colour-mix over --surface");
  return Number(m[1]) / 100;
})();

describe.each(["light", "dark"] as const)(
  "rota grid keeps department colours as border and tint, with names readable in %s",
  (theme) => {
    const t = themes[theme];
    const get = (name: string) => {
      const v = t.get(name);
      if (!v || !/^#[0-9a-f]{6}$/i.test(v)) throw new Error(`${theme} ${name} missing`);
      return v;
    };

    it.each(DEPTS)("%s: name (foreground) at least 4.5:1 on the cell tint", (d) => {
      const tint = mixOver(get(`--dept-${d}`), get("--surface"), tintShare);
      expect(contrastRatio(get("--foreground"), tint)).toBeGreaterThanOrEqual(4.5);
    });

    it.each(DEPTS)("%s: times (muted text) at least 4.5:1 on the cell tint", (d) => {
      const tint = mixOver(get(`--dept-${d}`), get("--surface"), tintShare);
      expect(contrastRatio(get("--muted-foreground"), tint)).toBeGreaterThanOrEqual(4.5);
    });

    it.each(DEPTS)("%s: the edge is at least 3:1 against the card", (d) => {
      expect(contrastRatio(get(`--dept-${d}`), get("--surface"))).toBeGreaterThanOrEqual(3);
    });
  },
);

describe("shift cells use the department colour only as edge and tint", () => {
  it.each([
    "src/modules/rota/components/rota-board.tsx",
    "src/modules/rota/components/day-view.tsx",
  ])("%s", (file) => {
    const src = readFileSync(join(root, file), "utf8");
    expect(src).toMatch(/"dept-tint dept-edge /);
    // Never department colour as text, and never a solid department fill behind text.
    expect(src).not.toMatch(/text-\(--dept|text-dept/);
    expect(src).not.toMatch(/bg-\(--dept/);
  });
});
