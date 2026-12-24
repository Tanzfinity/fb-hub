import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { contrastRatio, mixOver } from "./contrast";

const globals = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");

function tokens(selectorPattern: string): Map<string, string> {
  const match = new RegExp(`${selectorPattern}\\s*\\{([^}]*)\\}`).exec(globals);
  if (!match) throw new Error(`No block for ${selectorPattern}`);
  const map = new Map<string, string>();
  for (const m of match[1]
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    map.set(m[1], m[2].trim());
  }
  return map;
}

const lightTokens = tokens("(?:^|\\n):root");
const darkTokens = new Map([...lightTokens, ...tokens(':root\\[data-theme="dark"\\]')]);
const LOOK = ':has\\(\\[data-look="sunrise"\\]\\)';
const themes = {
  light: lightTokens,
  dark: darkTokens,
  // The signed-in app (owner, 24/12/2026). Tokens Sunrise leaves alone keep today's values.
  "sunrise light": new Map([...lightTokens, ...tokens(`:root${LOOK}`)]),
  "sunrise dark": new Map([...darkTokens, ...tokens(`:root\\[data-theme="dark"\\]${LOOK}`)]),
};

function colour(theme: keyof typeof themes, name: string): string {
  const value = themes[theme].get(`--${name}`);
  if (!value || !/^#[0-9a-f]{6}$/i.test(value))
    throw new Error(`${theme} ${name} is not a hex colour`);
  return value;
}

describe("contrastRatio", () => {
  it("matches the WCAG reference values", () => {
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 1);
    expect(contrastRatio("#137a71", "#ffffff")).toBeGreaterThanOrEqual(5.1);
  });

  it("is symmetrical", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 1);
  });
});

describe("mixOver", () => {
  it("returns the share of the foreground over the background", () => {
    expect(mixOver("#000000", "#ffffff", 0)).toBe("#ffffff");
    expect(mixOver("#000000", "#ffffff", 1)).toBe("#000000");
    expect(mixOver("#000000", "#ffffff", 0.5)).toBe("#808080");
  });
});

const ALL = ["light", "dark", "sunrise light", "sunrise dark"] as const;

describe.each(ALL)("%s theme contrast", (theme) => {
  it.each(["success", "warning", "danger", "info", "leave"])(
    "%s tone is readable on its 8% tint",
    (tone) => {
      const fg = colour(theme, tone);
      const tint = mixOver(fg, colour(theme, "surface"), 0.08);
      expect(contrastRatio(fg, tint)).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each(["success", "warning", "danger", "info", "leave"])(
    "%s tone is readable on its 8% tint over --surface-muted",
    (tone) => {
      const fg = colour(theme, tone);
      const tint = mixOver(fg, colour(theme, "surface-muted"), 0.08);
      expect(contrastRatio(fg, tint)).toBeGreaterThanOrEqual(4.5);
    },
  );

  it("--tint-foreground is readable on --tint", () => {
    expect(
      contrastRatio(colour(theme, "tint-foreground"), colour(theme, "tint")),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it("--accent-text is readable on --surface", () => {
    expect(
      contrastRatio(colour(theme, "accent-text"), colour(theme, "surface")),
    ).toBeGreaterThanOrEqual(4.5);
  });

  // Charts: ordinary bars and the first series use --chart-line; today's bar and the second
  // series use --chart-highlight. They must stand apart from each other and from the card.
  it("chart --chart-line and --chart-highlight are distinguishable (≥3:1)", () => {
    expect(
      contrastRatio(colour(theme, "chart-line"), colour(theme, "chart-highlight")),
    ).toBeGreaterThanOrEqual(3);
  });

  // Bars and gauge segments sit on a pale ghost track, so their edge meets the track, not the card.
  it.each(["chart-line", "chart-highlight"])(
    "chart %s stands out on --chart-track (≥3:1)",
    (name) => {
      expect(
        contrastRatio(colour(theme, name), colour(theme, "chart-track")),
      ).toBeGreaterThanOrEqual(3);
    },
  );

  it.each(["chart-line", "chart-highlight", "chart-covers"])(
    "chart %s stands out on --surface (≥3:1)",
    (name) => {
      expect(contrastRatio(colour(theme, name), colour(theme, "surface"))).toBeGreaterThanOrEqual(
        3,
      );
    },
  );

  it.each(
    [
      "foreground",
      "muted-foreground",
      "primary",
      "accent-text",
      "danger",
      "warning",
      "success",
      "info",
    ].flatMap((fg) => ["surface", "background", "surface-muted", "frame"].map((bg) => [fg, bg])),
  )("--%s text is readable on --%s", (fg, bg) => {
    expect(contrastRatio(colour(theme, fg), colour(theme, bg))).toBeGreaterThanOrEqual(4.5);
  });

  // The spa diary: words on each status colour, and the card's edge against the diary behind it.
  it.each([
    ["diary-booked", "diary-booked-edge"],
    ["diary-confirmed", "info"],
    ["diary-checked-in", "success"],
  ])("spa diary --%s is readable, with its edge --%s at 3:1 or more", (fill, edge) => {
    expect(contrastRatio(colour(theme, "foreground"), colour(theme, fill))).toBeGreaterThanOrEqual(
      4.5,
    );
    expect(contrastRatio(colour(theme, edge), colour(theme, "surface"))).toBeGreaterThanOrEqual(3);
  });

  it.each([
    ["primary-foreground", "primary"],
    ["accent-foreground", "accent"],
    ["hero-foreground", "hero"],
    ["danger", "danger-tint"],
    ["warning", "warning-tint"],
    ["danger-solid-foreground", "danger-solid"],
    ["danger-foreground", "danger"],
    ["ink-foreground", "ink"],
    ["panel-foreground", "panel"],
  ])("--%s is readable on --%s", (fg, bg) => {
    expect(contrastRatio(colour(theme, fg), colour(theme, bg))).toBeGreaterThanOrEqual(4.5);
  });

  it.each([
    ["input", "surface"],
    ["input", "surface-muted"],
    ["ring", "surface"],
    ["ring", "background"],
    // The 1px ring on the selected chip of a pill switch, against the track (WCAG 1.4.11).
    ["foreground", "surface-muted"],
  ])("--%s on --%s is at least 3:1 (borders, focus)", (fg, bg) => {
    expect(contrastRatio(colour(theme, fg), colour(theme, bg))).toBeGreaterThanOrEqual(3);
  });

  // Navy redesign (Stage N1): sidebar, status chips and the flat page ground.
  it.each([
    ["sidebar-foreground", "sidebar"],
    ["sidebar-muted", "sidebar"],
    ["sidebar-active-foreground", "sidebar-active"],
    ["success", "success-tint"],
    ["neutral-foreground", "neutral-tint"],
  ])("--%s is readable on --%s (≥4.5:1)", (fg, bg) => {
    expect(contrastRatio(colour(theme, fg), colour(theme, bg))).toBeGreaterThanOrEqual(4.5);
  });

  // Manager Assistant button (N2.0): text on --ai-surface and on its hover tint, AI chip text.
  it.each([
    ["foreground", "ai-surface"],
    ["foreground", "tint"],
    ["accent-text", "ai-chip"],
  ])("--%s is readable on --%s (assistant button, ≥4.5:1)", (fg, bg) => {
    expect(contrastRatio(colour(theme, fg), colour(theme, bg))).toBeGreaterThanOrEqual(4.5);
  });

  it("the AI chip text meets 4.5:1 on its tint when the tint sits on --ai-surface", () => {
    expect(
      contrastRatio(colour(theme, "accent-text"), colour(theme, "ai-chip")),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it("the assistant button edge is visible against the card (3:1 in dark)", () => {
    if (theme.endsWith("dark"))
      expect(
        contrastRatio(colour(theme, "ai-edge"), colour(theme, "surface")),
      ).toBeGreaterThanOrEqual(3);
  });

  // Overview: the Manager Assistant summary where it crosses the card's waves. (The header's
  // white text sits on drawn backgrounds, checked in the browser per design.)
  it.each([
    ["foreground", "ai-wave-1"],
    ["foreground", "ai-wave-2"],
  ])("--%s is readable on --%s (overview, ≥4.5:1)", (fg, bg) => {
    expect(contrastRatio(colour(theme, fg), colour(theme, bg))).toBeGreaterThanOrEqual(4.5);
  });

  // Department colours are a categorical set: none may be mistaken for a status colour.
  it("no --dept-* colour equals --warning, --danger or --success", () => {
    const status = ["warning", "danger", "success"].map((n) => colour(theme, n).toLowerCase());
    for (const [name, value] of themes[theme]) {
      if (name.startsWith("--dept-")) expect(status).not.toContain(value.toLowerCase());
    }
  });

  // Alert washes: bg-<tone>/9 over the page ground or a card. Links inside must stay readable.
  it.each(
    ["info", "success", "warning", "danger"].flatMap((t) =>
      ["ground", "surface"].map((b) => [t, b]),
    ),
  )("--primary and --accent-text are readable on the %s alert wash over --%s", (tone, base) => {
    const wash = mixOver(colour(theme, tone), colour(theme, base), 0.09);
    for (const fg of ["primary", "accent-text"])
      expect(contrastRatio(colour(theme, fg), wash)).toBeGreaterThanOrEqual(4.5);
  });

  it("--ground is a flat colour, not a gradient", () => {
    expect(colour(theme, "ground")).toBe(colour(theme, "background"));
  });

  it("--muted-foreground is readable on --table-head", () => {
    expect(
      contrastRatio(colour(theme, "muted-foreground"), colour(theme, "table-head")),
    ).toBeGreaterThanOrEqual(4.5);
  });
});

// Public pages in the Sunrise colours (owner, 24/12/2026): the parts only they have.
describe("Sunrise colours on public pages", () => {
  const own = tokens(':root:has\\(\\[data-look="sunrise-colours"\\]\\)');
  const get = (name: string) => own.get(name) ?? "";

  it("the sign-in panel's words are readable on its ground, lines and glow (≥4.5:1)", () => {
    const accent = colour("sunrise light", "accent");
    // The drawing lies over the panel at 55%, the peach glow over both at up to 30%.
    const drawn = mixOver(colour("sunrise light", "primary-hover"), get("--panel"), 0.55);
    for (const ground of [get("--panel"), drawn]) {
      expect(contrastRatio(get("--panel-foreground"), ground)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(accent, ground)).toBeGreaterThanOrEqual(4.5);
      const glow = mixOver(accent, ground, 0.3);
      expect(contrastRatio(get("--panel-foreground"), glow)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("the numbers on help pictures are readable and stand out on the light pictures", () => {
    expect(contrastRatio(get("--marker-foreground"), get("--marker"))).toBeGreaterThanOrEqual(4.5);
    for (const name of ["surface", "background", "box-peach", "box-mauve"])
      expect(
        contrastRatio(get("--marker"), colour("sunrise light", name)),
        name,
      ).toBeGreaterThanOrEqual(3);
  });

  it.each([
    ["sunrise light", "\\n\\.brand-navy"],
    ["sunrise dark", ':root\\[data-theme="dark"\\] \\.brand-navy'],
  ] as const)("help's own --info is readable on its tint in %s", (theme, block) => {
    const info = tokens(block).get("--info") ?? "";
    for (const ground of ["surface", "background"]) {
      const tint = mixOver(info, colour(theme, ground), 0.08);
      expect(contrastRatio(info, tint)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(colour(theme, "foreground"), tint)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("the logo is readable on the public headers and grounds (≥4.5:1)", () => {
    for (const [theme, block] of [
      ["sunrise light", "\\n\\.brand-navy"],
      ["sunrise dark", ':root\\[data-theme="dark"\\] \\.brand-navy'],
    ] as const)
      for (const logo of [tokens(block), themes[theme]])
        for (const word of ["--logo-word", "--logo-hub"])
          for (const ground of ["header", "background", "surface"])
            expect(
              contrastRatio(logo.get(word) ?? "", colour(theme, ground)),
              `${theme} ${word} on ${ground}`,
            ).toBeGreaterThanOrEqual(4.5);
  });
});

describe("dark blocks", () => {
  it("the device-preference block matches the forced dark block", () => {
    expect([...tokens(':root:not\\(\\[data-theme="light"\\]\\)')]).toEqual([
      ...tokens(':root\\[data-theme="dark"\\]'),
    ]);
  });
});

// App pages in the landing-page style (plan 2026-12-13, task L1.1; boards APP1–APP5, D1/D2).
describe("landing style tokens", () => {
  it.each([
    ["background", "#eaf5fc"],
    ["ground", "#eaf5fc"],
    ["foreground", "#14263d"],
    ["ink", "#14263d"],
    ["muted-foreground", "#52657c"],
    ["border", "#cfe5f5"],
    ["card-edge", "#cfe5f5"],
    ["tint", "#ddeff9"],
    ["cta", "#0a7266"],
    ["cta-foreground", "#ffffff"],
  ])("light --%s is %s", (name, value) => {
    expect(colour("light", name).toLowerCase()).toBe(value);
  });

  it.each([
    ["background", "#0d1d30"],
    ["surface", "#132a42"],
    ["foreground", "#eaf3fb"],
    ["muted-foreground", "#a3b8cc"],
    ["border", "#25425f"],
    ["accent-text", "#7cbcf5"],
  ])("dark --%s is %s (board D1)", (name, value) => {
    expect(colour("dark", name).toLowerCase()).toBe(value);
  });

  it.each([
    "band",
    "strip-1",
    "strip-2",
    "strip-3",
    "strip-4",
    "panel-glass-fill",
    "panel-glass-edge",
    "panel-glass-sheen",
    "panel-glass-shadow",
    "hero-wash",
    "gradient-word",
    "icon-disc",
  ])("--%s is defined in both themes", (name) => {
    expect(themes.light.get(`--${name}`)).toBeTruthy();
    expect(themes.dark.get(`--${name}`)).toBeTruthy();
  });

  it.each(ALL)("%s --cta-foreground is readable on --cta, also when pointed at", (theme) => {
    for (const bg of ["cta", "cta-hover"])
      expect(
        contrastRatio(colour(theme, "cta-foreground"), colour(theme, bg)),
      ).toBeGreaterThanOrEqual(4.5);
  });

  it("no coloured glow behind the glass panel (radial gradients) in either theme", () => {
    for (const theme of ["light", "dark"] as const)
      for (const name of ["panel-glass-fill", "panel-glass-shadow", "hero-wash"])
        expect(themes[theme].get(`--${name}`)).not.toMatch(/radial-gradient/);
  });
});

describe("gradient title word", () => {
  it("both stops of the light gradient are readable on the hero wash's sky end", () => {
    const stops = themes.light.get("--gradient-word")!.match(/#[0-9a-f]{6}/gi)!;
    expect(stops).toHaveLength(2);
    for (const stop of stops) expect(contrastRatio(stop, "#ddeff9")).toBeGreaterThanOrEqual(4.5);
  });
});

describe("header band", () => {
  // White labels sit on the band itself.
  it.each(ALL)("white text meets 4.5:1 on every %s band stop", (theme) => {
    const stops = themes[theme].get("--band")!.match(/#[0-9a-f]{6}/gi)!;
    expect(stops.length).toBeGreaterThanOrEqual(2);
    for (const stop of stops) {
      expect(contrastRatio("#ffffff", stop), stop).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe.each(["sunrise light", "sunrise dark"] as const)("%s", (theme) => {
  it.each([
    "background",
    "surface",
    "surface-muted",
    "box-peach",
    "box-mauve",
    "box-cream",
    "header",
  ])("text is readable on --%s", (bg) => {
    for (const fg of ["foreground", "muted-foreground", "accent-text", "danger-text"])
      expect(contrastRatio(colour(theme, fg), colour(theme, bg)), fg).toBeGreaterThanOrEqual(4.5);
  });

  it("the main text is readable on every stop of --home-band", () => {
    const stops = themes[theme].get("--home-band")!.match(/#[0-9a-f]{6}/gi)!;
    expect(stops).toHaveLength(3);
    for (const stop of stops)
      expect(contrastRatio(colour(theme, "foreground"), stop), stop).toBeGreaterThanOrEqual(4.5);
  });

  it("field borders are 3:1 on every ground a field sits on", () => {
    for (const bg of ["surface", "surface-muted", "background"])
      expect(contrastRatio(colour(theme, "input"), colour(theme, bg)), bg).toBeGreaterThanOrEqual(
        3,
      );
  });

  it.each([
    ["primary-foreground", "primary"],
    ["primary-foreground", "primary-hover"],
    ["count-foreground", "count"],
    ["header-foreground", "header"],
    ["logo-word", "header"],
    ["logo-hub", "header"],
  ])("--%s is readable on --%s", (fg, bg) => {
    expect(contrastRatio(colour(theme, fg), colour(theme, bg))).toBeGreaterThanOrEqual(4.5);
  });
});
