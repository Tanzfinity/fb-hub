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

/** How the three kinds of colour blindness see a colour (Machado and others, 2009), linear RGB. */
const EYES = {
  typical: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  protan: [
    0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998,
  ],
  deutan: [
    0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881,
  ],
  tritan: [
    1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039,
  ],
};

/** How different two colours look (CIE76), through those eyes. About 2 is the least one can see. */
function difference(a: string, b: string, eyes: keyof typeof EYES): number {
  const m = EYES[eyes];
  const lab = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    const [R, G, B] = [0, 3, 6].map((i) =>
      Math.min(1, Math.max(0, m[i] * r + m[i + 1] * g + m[i + 2] * bl)),
    );
    const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
    const y = f(0.2126 * R + 0.7152 * G + 0.0722 * B);
    const z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  };
  const [p, q] = [lab(a), lab(b)];
  return Math.hypot(...p.map((v, i) => v - q[i]));
}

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

  // Booked has its own ink (27/12/2026): the peach is as light on the dark page. There the card
  // itself stands out, so its darker edge need not.
  it("a booked card in the spa diary is readable, and stands out 3:1 or more", () => {
    const [fill, edge, ink] = ["", "-edge", "-ink"].map((n) => colour(theme, `diary-booked${n}`));
    const stands = [fill, edge].map((c) => contrastRatio(c, colour(theme, "surface")));
    expect(contrastRatio(ink, fill)).toBeGreaterThanOrEqual(4.5);
    expect(Math.max(...stands)).toBeGreaterThanOrEqual(3);
  });

  it("a clash's red edge shows round a booked card, on the page and on the card", () => {
    const red = colour(theme, "diary-booked-clash");
    expect(contrastRatio(red, colour(theme, "surface"))).toBeGreaterThanOrEqual(3);
    expect(difference(red, colour(theme, "diary-booked"), "typical")).toBeGreaterThanOrEqual(25);
  });

  // The spa diary: words on each status colour, and the card's edge against the diary behind it.
  it.each([
    ["diary-confirmed", "diary-confirmed-edge"],
    ["diary-checked-in", "success"],
    ["surface", "success"], // completed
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

  it.each(["sunrise light", "sunrise dark"] as const)(
    "help tips and notices are readable on their --info tint in %s",
    (theme) => {
      const info = colour(theme, "info");
      for (const ground of ["surface", "background"]) {
        const tint = mixOver(info, colour(theme, ground), 0.09);
        expect(contrastRatio(info, tint)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(colour(theme, "foreground"), tint)).toBeGreaterThanOrEqual(4.5);
      }
    },
  );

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

  // The spa diary (owner, 24/12/2026: Sunrise). Every fill and edge, on open and on closed time.
  it("diary words and edges are readable on every ground", () => {
    for (const fill of ["diary-confirmed", "diary-checked-in", "neutral-tint"])
      expect(contrastRatio(colour(theme, "foreground"), colour(theme, fill)), fill).toBeGreaterThan(
        4.5,
      );
    for (const ground of ["surface", "neutral-tint"].map((n) => colour(theme, n))) {
      for (const edge of ["diary-confirmed-edge", "success", "input"])
        expect(contrastRatio(colour(theme, edge), ground), edge).toBeGreaterThanOrEqual(3);
      const booked = ["diary-booked", "diary-booked-edge"].map((n) => colour(theme, n));
      expect(Math.max(...booked.map((c) => contrastRatio(c, ground)))).toBeGreaterThanOrEqual(3);
      // "Getting the room ready" is drawn at 60%.
      const stripes = mixOver(colour(theme, "diary-turnover"), ground, 0.6);
      expect(contrastRatio(stripes, ground)).toBeGreaterThanOrEqual(3);
    }
  });

  it("diary statuses stay apart, for colour-blind people too", () => {
    const fills = ["diary-booked", "diary-confirmed", "diary-checked-in", "surface"];
    for (const eyes of Object.keys(EYES) as (keyof typeof EYES)[])
      for (const [i, a] of fills.entries())
        for (const b of fills.slice(i + 1))
          expect(
            difference(colour(theme, a), colour(theme, b), eyes),
            `${eyes}: ${a}, ${b}`,
          ).toBeGreaterThanOrEqual(10);
  });

  // The rota (owner, 24/12/2026: Sunrise).
  it("rota words are readable on the head row, today, leave and open time", () => {
    const grounds: [string, string[]][] = [
      ["rota-head", ["foreground", "muted-foreground", "accent-text", "info", "danger"]],
      ["rota-today", ["foreground", "muted-foreground"]],
    ];
    for (const [bg, words] of grounds)
      for (const fg of words)
        expect(
          contrastRatio(colour(theme, fg), colour(theme, bg)),
          `${fg} on ${bg}`,
        ).toBeGreaterThanOrEqual(4.5);
    // The leave pill: 12% over a cell that is already 8% leave.
    const leave = colour(theme, "leave");
    const pill = mixOver(leave, mixOver(leave, colour(theme, "surface"), 0.08), 0.12);
    expect(contrastRatio(leave, pill)).toBeGreaterThanOrEqual(4.5);
  });

  it("event badges in the rota's head row are readable on their 8% tint", () => {
    for (const tone of ["info", "danger"]) {
      const tint =
        tone === "info"
          ? mixOver(colour(theme, tone), colour(theme, "rota-head"), 0.08)
          : colour(theme, "danger-tint");
      expect(contrastRatio(colour(theme, tone), tint), tone).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("the ring of an unsaved shift is 3:1 on every cell", () => {
    for (const bg of ["surface", "surface-muted", "rota-today"])
      expect(contrastRatio(colour(theme, "rota-mark"), colour(theme, bg)), bg).toBeGreaterThan(3);
  });

  it("meal letters are readable, and the three meals stay apart", () => {
    const meals = ["breakfast", "lunch", "dinner"];
    for (const m of meals)
      expect(
        contrastRatio(colour(theme, `meal-${m}-fg`), colour(theme, `meal-${m}-bg`)),
        m,
      ).toBeGreaterThanOrEqual(4.5);
    for (const [i, a] of meals.entries())
      for (const b of meals.slice(i + 1))
        expect(
          difference(colour(theme, `meal-${a}-bg`), colour(theme, `meal-${b}-bg`), "typical"),
          `${a}, ${b}`,
        ).toBeGreaterThanOrEqual(8);
  });

  it("rain, snow and cloud pictures stand out on their box (≥3:1)", () => {
    for (const n of ["wx-cloud-stroke", "wx-rain", "wx-snow"])
      expect(contrastRatio(colour(theme, n), colour(theme, "surface")), n).toBeGreaterThanOrEqual(
        3,
      );
  });
});

/** The phone design (27/12/2026): its cards, tiles and bar, in both themes. */
describe.each(["sunrise light", "sunrise dark"] as const)("the phone design, %s", (theme) => {
  const card2 = theme === "sunrise light" ? "box-cream" : "box-peach";
  it.each([
    ["foreground", "box-mauve"],
    ["muted-foreground", "box-mauve"],
    ["foreground", card2],
    ["muted-foreground", card2],
    ["accent-foreground", "accent"],
    ["foreground", "surface"],
    ["muted-foreground", "surface"],
    ["primary-foreground", "primary"],
    ["primary-foreground", "primary-hover"],
  ])("%s on %s is 4.5:1", (text, bg) => {
    expect(contrastRatio(colour(theme, text), colour(theme, bg))).toBeGreaterThanOrEqual(4.5);
  });

  it("the title is 4.5:1 on every colour of the glow", () => {
    const glow = [...globals.matchAll(/--phone-glow-\d: (#[0-9a-f]{6})/g)].map((m) => m[1]);
    expect(glow).toHaveLength(9);
    for (const c of theme === "sunrise light" ? glow.slice(0, 3) : glow.slice(3))
      expect(contrastRatio(colour(theme, "foreground"), c), c).toBeGreaterThanOrEqual(4.5);
  });
});

/** The spa diary's solid blocks on a computer (approved 27/12/2026), in raised.css. */
describe.each([
  ["sunrise light", ":root "],
  ["sunrise dark", ':root[data-theme="dark"] '],
] as const)("the spa diary's blocks, %s", (theme, root) => {
  const css = readFileSync(join(process.cwd(), "src/app/raised.css"), "utf8").replaceAll(
    ':where([data-look="sunrise"]) ',
    "",
  );
  const block = (cls: string) => {
    const at = css.indexOf(`\n  ${root}.${cls} {`);
    expect(at, cls).toBeGreaterThan(-1);
    const body = css.slice(at, css.indexOf("}", at));
    return (part: string) => {
      const value = new RegExp(`--block-${part}: ([^;]+);`).exec(body)?.[1] ?? "";
      const token = /^var\(--([\w-]+)\)$/.exec(value);
      return token ? colour(theme, token[1]) : value;
    };
  };
  const TONES = ["tone-booked", "tone-confirmed", "dept-green", "tone-completed"];

  it.each(TONES)("%s: words are 4.5:1 from top to bottom", (tone) => {
    const c = block(tone);
    for (const part of ["top", "bottom"])
      expect(contrastRatio(c("ink"), c(part)), part).toBeGreaterThanOrEqual(4.5);
  });

  it.each(TONES)("%s: stands out 3:1 from open and from closed time", (tone) => {
    const c = block(tone);
    for (const ground of ["surface", "neutral-tint"])
      expect(
        Math.max(
          ...["edge", "top", "bottom"].map((p) => contrastRatio(c(p), colour(theme, ground))),
        ),
        ground,
      ).toBeGreaterThanOrEqual(3);
  });

  it("stay apart, for colour-blind people too", () => {
    for (const eyes of Object.keys(EYES) as (keyof typeof EYES)[])
      for (const part of ["top", "bottom"])
        for (const [i, a] of TONES.entries())
          for (const b of TONES.slice(i + 1))
            expect(
              difference(block(a)(part), block(b)(part), eyes),
              `${eyes}: ${a}, ${b}, ${part}`,
            ).toBeGreaterThanOrEqual(10);
  });

  it("booked is peach on every screen, never yellow", () => {
    const hue = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      expect(r).toBeGreaterThan(g);
      expect(g).toBeGreaterThan(b);
      return (60 * (g - b)) / (r - b);
    };
    const c = block("tone-booked");
    for (const hex of [c("top"), c("bottom"), colour(theme, "diary-booked")]) {
      expect(hue(hex), hex).toBeGreaterThan(10);
      expect(hue(hex), hex).toBeLessThan(35);
    }
  });

  it("a clash's red edge stands out 3:1 from the page", () => {
    const edge = block("block-3d-clash")("edge");
    expect(edge).toBe(theme === "sunrise light" ? "#b3150f" : "#e0352a");
    expect(contrastRatio(edge, colour(theme, "surface"))).toBeGreaterThanOrEqual(3);
  });
});
