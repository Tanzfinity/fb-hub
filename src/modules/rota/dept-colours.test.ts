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
const dark = new Map([...light, ...block(':root\\[data-theme="dark"\\]')]);
const LOOK = ':has\\(\\[data-look="sunrise"\\]\\)';
const themes = {
  light,
  dark,
  // What the rota wears on screen (owner, 24/12/2026).
  "sunrise light": new Map([...light, ...block(`:root${LOOK}`)]),
  "sunrise dark": new Map([...dark, ...block(`:root\\[data-theme="dark"\\]${LOOK}`)]),
};
const THEMES = Object.keys(themes) as (keyof typeof themes)[];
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

describe.each(THEMES)(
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

describe("shift cells use the department colour as edge and tint, or as a tested solid block", () => {
  it.each([
    "src/modules/rota/components/rota-board.tsx",
    "src/modules/rota/components/day-view.tsx",
  ])("%s", (file) => {
    const src = readFileSync(join(root, file), "utf8");
    expect(src).toMatch(/\bdept-tint dept-edge /);
    // Never department colour as text. A solid department fill behind words is only ever
    // `.block-3d` or `.dept-tab` (screens from 768 px), whose contrast raised.test.ts checks;
    // phones and paper keep this tint.
    expect(src).not.toMatch(/text-\(--dept|text-dept/);
    expect(src).not.toMatch(/bg-\(--dept/);
  });
});

/*
 * Design rollout Task 5 (owner, 12/12/2026): department names on the rota use a darker shade of
 * their own colour (`dept-ink`: the colour mixed into the text colour, so it is darker in light
 * mode and lighter in dark mode), and department group rows get a soft band (`dept-band`). Both
 * are screen only, so the printed rota is unchanged.
 */
function share(cls: string, into: string): number {
  const m = new RegExp(
    `\\.${cls}\\s*\\{[^}]*color-mix\\(in srgb, var\\(--dept[^%]*?\\)\\)\\s*(\\d+)%,\\s*var\\(--${into}\\)\\)`,
  ).exec(css);
  if (!m) throw new Error(`${cls} is not a colour-mix into --${into}`);
  return Number(m[1]) / 100;
}

describe.each(THEMES)("department names in their darker shade (%s)", (theme) => {
  const t = themes[theme];
  const get = (name: string) => t.get(name) as string;
  const inkShare = share("dept-ink", "foreground");
  const bandShare = share("dept-band", "surface");

  it.each(DEPTS)("%s: name at least 4.5:1 on the card, the shift tint and the group band", (d) => {
    const ink = mixOver(get(`--dept-${d}`), get("--foreground"), inkShare);
    for (const bg of [
      get("--surface"),
      mixOver(get(`--dept-${d}`), get("--surface"), tintShare),
      mixOver(get(`--dept-${d}`), get("--surface"), bandShare),
    ])
      expect(contrastRatio(ink, bg)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(DEPTS)("%s: people count (muted text) at least 4.5:1 on the group band", (d) => {
    const band = mixOver(get(`--dept-${d}`), get("--surface"), bandShare);
    expect(contrastRatio(get("--muted-foreground"), band)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("the rota shows department names in their darker shade, on screen only", () => {
  it("dept-ink and dept-band live inside @media screen", () => {
    const screen = /@media screen\s*\{([\s\S]*?)\n\}/g;
    const inside = [...css.matchAll(screen)].map((m) => m[1]).join("\n");
    expect(inside).toMatch(/\.dept-ink\s*\{/);
    expect(inside).toMatch(/\.dept-band\s*\{/);
  });

  it("group rows use the band and the darker name; the key uses the darker name; the filter pills use plain text and a colour bar (FINAL-rota)", () => {
    const board = readFileSync(join(root, "src/modules/rota/components/rota-board.tsx"), "utf8");
    expect(board).toMatch(/dept-band/);
    expect(board.match(/dept-ink/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    const toolbar = readFileSync(
      join(root, "src/modules/rota/components/view-toolbar.tsx"),
      "utf8",
    );
    expect(toolbar).not.toMatch(/dept-ink/);
    expect(toolbar).toMatch(/dept-swatch/);
  });
});
