import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { contrastRatio, mixOver } from "@/lib/contrast";
import type { BusinessColours } from "./choice";
import { difference } from "./maths";
import { PALETTE_IDS, PALETTES } from "./palettes";
import { STATUS } from "./status-colours";
import { previewTokens, SUNRISE } from "./sunrise";
import { themeTokens, type Mode, type ThemeTokens } from "./theme";

const MODES: Mode[] = ["light", "dark"];
const hexes = (value: string) => value.match(/#[0-9a-f]{6}/g) ?? [];

/** Every pair of colours a business can touch and what it must reach (as contrast.test.ts). */
function tooLow(tokens: ThemeTokens, mode: Mode): string[] {
  const all: ThemeTokens = { ...tokens, ...STATUS[mode], white: "#ffffff" };
  const bad: string[] = [];
  const check = (label: string, a: string, b: string, min: number) => {
    const ratio = contrastRatio(a, b);
    if (ratio < min) bad.push(`${mode} ${label}: ${a} on ${b} is ${ratio.toFixed(2)}`);
  };
  const pairs = (words: string[], grounds: string[], min: number) => {
    for (const w of words) for (const g of grounds) check(`${w} on ${g}`, all[w], all[g], min);
  };
  const status = ["danger", "warning", "success"];
  const boxes = ["box-peach", "box-mauve", "box-cream"];
  pairs(
    ["foreground", "muted-foreground", "primary", "accent-text", "info", ...status],
    ["surface", "background", "surface-muted", "table-head", "header"],
    4.5,
  );
  pairs(["foreground", "muted-foreground", "accent-text", ...status], boxes, 4.5);
  for (const [w, g] of [
    ["cta-foreground", "cta"],
    ["cta-foreground", "cta-hover"],
    ["primary-foreground", "primary"],
    ["primary-foreground", "primary-hover"],
    ["accent-foreground", "accent"],
    ["ink-foreground", "ink"],
    ["hero-foreground", "hero"],
    ["tint-foreground", "tint"],
    ["foreground", "tint"],
    ["accent-text", "ai-chip"],
    ["header-foreground", "header"],
    ["neutral-foreground", "neutral-tint"],
    ["sidebar-foreground", "sidebar"],
    ["sidebar-muted", "sidebar"],
    ["sidebar-active-foreground", "sidebar-active"],
    ["search-hint", "surface"],
    ["foreground", "rota-head"],
    ["foreground", "rota-today"],
  ])
    pairs([w], [g], 4.5);
  for (const stop of hexes(tokens["home-band"]))
    check("foreground on Home's band", tokens.foreground, stop, 4.5);
  for (const stop of hexes(tokens.band)) check("white on the band", "#ffffff", stop, 4.5);
  for (const s of [...status, "info"])
    for (const g of ["background", "surface"])
      for (const w of ["primary", s])
        check(`${w} on the ${s} wash`, all[w], mixOver(all[s], all[g], 0.09), 4.5);
  pairs(["input"], ["surface", "surface-muted"], 3);
  pairs(["ring"], ["surface", "background"], 3);
  pairs(["chart-line"], ["surface", "chart-track"], 3);
  pairs(["chart-highlight"], ["chart-line", "chart-track"], 3);
  pairs(["rota-mark", "chart-covers"], ["surface"], 3);
  // A button is its own colour against the card, or has a line round it.
  if (contrastRatio(tokens.cta, tokens.surface) < 3) {
    const [edge] = hexes(tokens["rim-shadow"]);
    check("the edge of a button on the card", edge ?? tokens.cta, tokens.surface, 3);
    check("the edge of a button on the page", edge ?? tokens.cta, tokens.background, 3);
  }
  return bad;
}

const redness = (hex: string, mode: Mode) =>
  Math.min(difference(hex, STATUS[mode]["danger-solid"]), difference(hex, STATUS[mode].danger));

describe("the 17 palettes", () => {
  it("are the owner's own colours, unaltered", () => {
    const list = PALETTE_IDS.map((id) => [id, ...PALETTES[id].colours].join(" ").toUpperCase());
    expect(list).toEqual([
      "WINE-PEACH #59171B #FED7B8",
      "PEARL-WINTER #D8D2C8 #B8C4C9 #879BA7 #F2EEE7 #A99C91",
      "MULLED-WINE #4C172A #70283C #934A4D #B98A70 #E1CDB7",
      "OCEAN-BREEZE #DFF7FF #7FCDFF",
      "PEARL-MAUVE #FDFCFB #D8BFD8",
      "EUCALYPTUS-GLOW #F4EFE6 #A7C4A0",
      "DREAMY-PERIWINKLE #E7D8FF #B8C0FF",
      "MINT-LAGOON #DFF6F0 #6DD5C4",
      "ELITE-BLUE #0251B0 #D1FF42 #C7D1DD",
      "BORDO #6C151E #0F3D3A #F5DABF",
      "DUTCH-WHITE #F7E5C1 #B8A85D #1C393F",
      "DEEP-GREEN #30360E #787F56 #E2D4B9",
      "MUSHROOM-BROWN #705A4C #A38F82",
      "DARK-MERLOT #462B30 #9B5F6E",
      "SMOKY-GREY #BBC4CB #676662",
      "COCOA-BROWN #6F512F #D0C7B6",
      "GOLDEN-AMBER #F8B936 #C39F85",
    ]);
  });

  it.each(PALETTE_IDS)("%s uses only its own colours for its jobs", (palette) => {
    const { colours, ...jobs } = PALETTES[palette];
    for (const hex of hexes(JSON.stringify(jobs))) expect(colours).toContain(hex);
  });

  it.each(PALETTE_IDS)("%s reads well in light and in dark", (palette) => {
    expect(MODES.flatMap((mode) => tooLow(themeTokens({ palette }, mode), mode))).toEqual([]);
  });

  it.each(PALETTE_IDS)("%s keeps buttons, links and bars away from danger red", (palette) => {
    for (const mode of MODES) {
      const t = themeTokens({ palette }, mode);
      for (const name of ["cta", "cta-hover", "primary", "chart-line"])
        expect(redness(t[name], mode), `${mode} ${name} ${t[name]}`).toBeGreaterThanOrEqual(25);
    }
  });

  it("gives the pale amber button a line round it, and no other", () => {
    for (const palette of PALETTE_IDS)
      expect(themeTokens({ palette }, "light")["rim-shadow"] !== "none", palette).toBe(
        palette === "golden-amber",
      );
  });
});

describe("a business's own colours", () => {
  it("read well whatever is picked", () => {
    const edges = ["#000000", "#ffffff", "#ff0000", "#00ff00", "#0000ff", "#ffff00", "#ff00ff"];
    edges.push("#00ffff", "#808080", "#c42b23", "#b42318", "#ffb3ab", "#f8b936");
    let seed = 7;
    const next = () => (seed = (seed * 16807) % 2147483647);
    const any = () => `#${(next() % 0x1000000).toString(16).padStart(6, "0")}`;
    const picks: BusinessColours[] = edges.flatMap((main) =>
      edges.map((support) => ({ main, support, page: next() % 2 ? any() : undefined })),
    );
    for (let i = 0; i < 250; i++) picks.push({ main: any(), support: any(), page: any() });
    const bad: string[] = [];
    for (const pick of picks)
      for (const mode of MODES) {
        const t = themeTokens(pick, mode);
        const problems = tooLow(t, mode);
        for (const name of ["cta", "primary", "chart-line"])
          if (redness(t[name], mode) < 25) problems.push(`${mode} ${name} ${t[name]} is red`);
        if (problems.length) bad.push(`${JSON.stringify(pick)} ${problems.join("; ")}`);
      }
    expect(bad.slice(0, 5)).toEqual([]);
  }, 60_000);

  it("keep the main colour as it is when white words read on it", () => {
    expect(themeTokens({ main: "#0f5c6e", support: "#f3c9a5" }, "light").cta).toBe("#0f5c6e");
  });
});

describe("what the colours may write", () => {
  const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );
  const sunrise = /:root:has\(\[data-look="sunrise"\]\)\s*\{([^}]*)\}/.exec(css)![1];
  const sunriseNames = [...sunrise.matchAll(/--([\w-]+)\s*:/g)].map((m) => m[1]);
  /** Status, categories, sizes and corners: the same in every palette. */
  const NEVER =
    /^(success|warning|danger|count|leave|meal|wx|diary|dept|area|logo|font|radius|button|chart-covers|marker|panel(?!-glass))/;
  const names = Object.keys(themeTokens({ palette: "bordo" }, "light"));

  it("is the same list in light, in dark and for own colours", () => {
    for (const choice of [
      { palette: "elite-blue" },
      { main: "#123456", support: "#abcdef" },
    ] as const)
      for (const mode of MODES) expect(Object.keys(themeTokens(choice, mode))).toEqual(names);
  });

  it("is never a status, a category, a size or a corner", () => {
    expect(names.filter((n) => NEVER.test(n))).toEqual([]);
  });

  it("leaves no colour of Sunrise behind that is not on the never list", () => {
    const left = sunriseNames.filter((n) => !names.includes(n) && !NEVER.test(n));
    expect(left.sort()).toEqual([
      "glass-hairline",
      "glass-highlight",
      "glass-shadow-far",
      "glass-shadow-near",
      "shadow-card",
    ]); // none of them has a colour in Sunrise
  });

  it("writes only tokens that the app has", () => {
    const known = css + readFileSync(join(process.cwd(), "src/app/raised.css"), "utf8");
    for (const name of names) expect(known, name).toContain(`--${name}:`);
  });
});

describe("Sunrise's values that are written a second time", () => {
  const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");
  const blocks = {
    light: /\n {2}:root:has\(\[data-look="sunrise"\]\)\s*\{([^}]*)\}/.exec(css)![1],
    dark: /:root\[data-theme="dark"\]:has\(\[data-look="sunrise"\]\)\s*\{([^}]*)\}/.exec(css)![1],
  };

  it.each(MODES)("are those of globals.css in %s", (mode) => {
    for (const [name, value] of Object.entries({ ...STATUS[mode], ...SUNRISE[mode] }))
      expect(blocks[mode], `${mode} ${name}`).toContain(`--${name}: ${value};`);
  });

  it("are enough for the preview, which never borrows a colour from the page round it", () => {
    const source = readFileSync(
      join(process.cwd(), "src/app/app/[orgSlug]/settings/colours/colours-preview.tsx"),
      "utf8",
    ).split("function Picture(")[1];
    const used = [...source.matchAll(/(?:bg|text|border)-(?:\(image:--)?([a-z-]+)/g)].map(
      (m) => m[1],
    );
    const known = Object.keys(previewTokens(null, "light"));
    const sizes = /^(sm|xl|base|t)$/;
    expect(used.length).toBeGreaterThan(8);
    expect(used.filter((name) => !sizes.test(name) && !known.includes(name))).toEqual([]);
  });

  it("draws the preview's pills in the app's own tints", () => {
    for (const mode of MODES)
      for (const s of ["success", "warning", "danger"])
        expect(blocks[mode]).toContain(
          `--${s}-tint: ${previewTokens({ palette: "bordo" }, mode)[`${s}-tint`]};`,
        );
  });

  it.each(MODES)("keep the pills of the preview readable in %s, whatever is chosen", (mode) => {
    for (const choice of [null, ...PALETTE_IDS.map((palette) => ({ palette }))]) {
      const t = previewTokens(choice, mode);
      for (const s of ["success", "warning", "danger"])
        expect(
          contrastRatio(t[s], t[`${s}-tint`]),
          `${JSON.stringify(choice)} ${s}`,
        ).toBeGreaterThanOrEqual(4.5);
    }
  });
});
