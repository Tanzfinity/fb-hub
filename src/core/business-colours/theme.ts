import { contrastRatio as contrast, mixOver } from "@/lib/contrast";
import type { BusinessColours, OwnColours } from "./choice";
import { at, difference, lch, luminance, until } from "./maths";
import { PALETTES, type Recipe, type Shade } from "./palettes";
import { STATUS } from "./status-colours";

/**
 * Turns a business's few colours into every colour the signed-in app takes from its tokens
 * (docs/superpowers/specs/2026-12-29-business-colours-design.md). Pure, and the same for the 17
 * palettes and a business's own colours. Colours only: no size, corner, logo, status, department,
 * allergen or diary token is ever written. `theme.test.ts` proves the contrast.
 */
export type Mode = "light" | "dark";
export type ThemeTokens = Record<string, string>;

const WHITE = "#ffffff";
/** Colour difference that is easy to see. */
const CLEAR = 25;

/** The angle between two hues, 0 to π. */
const hueGap = (a: string, b: string) => {
  const d = Math.abs(lch(a)[2] - lch(b)[2]);
  return Math.min(d, 2 * Math.PI - d);
};

/** The jobs of a business's own two colours. */
function ownRecipe({ main, support, page }: OwnColours): Recipe {
  // A red or orange main colour turns pink when it is made light, like the words of an error.
  const reddish =
    lch(main)[1] > 0.02 &&
    [STATUS.light.danger, STATUS.dark.danger, STATUS.dark.warning].some(
      (s) => hueGap(main, s) < 0.7,
    );
  return {
    main,
    ink: [main, Math.min(0.27, lch(main)[0]), 0.05],
    ...(page ? { page: [page, 0.98, 0.01] as const } : {}),
    ...(reddish ? { night: [support, 0.9, 0.04] as const } : {}),
    boxes: [
      [support, 0.9, 0.05],
      [main, 0.925, 0.035],
      [support, 0.955, 0.025],
    ],
    band: [
      [support, 0.97, 0.02],
      [support, 0.9, 0.055],
      [main, 0.8, 0.07],
    ],
    accent: [support, Math.max(0.75, lch(support)[0]), 0.12],
    chart: [main, support],
  };
}

const shade = (s: Shade): string =>
  typeof s === "string" ? s : at(s[0], s[1], s[2] === "keep" ? 1 : s[2]);
/** The owner's colour that a shade is made from. */
const source = (s: Shade): string => (typeof s === "string" ? s : s[0]);

export function themeTokens(choice: BusinessColours, mode: Mode): ThemeTokens {
  const recipe: Recipe = "palette" in choice ? PALETTES[choice.palette] : ownRecipe(choice);
  const light = mode === "light";
  const status = STATUS[mode];
  const statusWords = [status.danger, status.warning, status.success];
  const main = shade(recipe.main);
  const pale = contrast(main, WHITE) < 4.5;
  const strong = luminance(main) > 0.3 ? at(main, lch(main)[0], 1, recipe.vivid ?? 1.15) : main;
  const support = source(recipe.boxes[0]);
  /** An ordinary button, link or bar never passes for Delete or an error. */
  const clearOfRed = (c: string, by = CLEAR) =>
    Math.min(difference(c, status["danger-solid"]), difference(c, status.danger)) >= by;

  const base = light ? lightBase() : darkBase();
  const { surface, page, ink, quiet, primary, hover, onPrimary, boxes, band, border, tint } = base;

  // Buttons: the owner's own colour when white words read on it, else a darker shade.
  const cta = recipe.button
    ? recipe.button
    : light
      ? until(
          pale ? strong : main,
          -1,
          (c) => contrast(c, WHITE) >= (pale ? 5 : 4.5) && clearOfRed(c),
        )
      : primary;
  const ctaHover = recipe.button
    ? at(cta, lch(cta)[0] - 0.05)
    : light && pale
      ? at(cta, lch(cta)[0] - 0.07)
      : hover;
  // A pale button is hard to see on white: a darker line of its own colour round it.
  const edge =
    contrast(cta, surface) < 3
      ? `inset 0 0 0 1px ${until(cta, -1, (c) => contrast(c, surface) >= 3.2 && contrast(c, page) >= 3)}`
      : "none";

  const accent = shade(recipe.accent);
  const deepest = at(main, 0.2, 0.03);
  const onAccent = light && contrast(ink, accent) >= 4.5 ? ink : deepest;

  const track = light ? at(support, 0.935, 0.02) : at(main, 0.3, 0.03);
  const bar = chartBar();
  // "For information" follows the brand unless it could pass for a warning, an error or "done".
  const info = statusWords.every((s) => difference(primary, s) >= CLEAR)
    ? primary
    : light
      ? "#46566b"
      : "#b9c6d8";

  const shadowRgb = light ? [1, 3, 5].map((i) => parseInt(ink.slice(i, i + 2), 16)) : [0, 0, 0];
  const shadow = (alpha: number) => `rgb(${shadowRgb.join(" ")} / ${alpha})`;
  const gradient = (direction: string, stops: readonly string[]) =>
    `linear-gradient(${direction}, ${stops.join(", ")})`;
  const strip = light ? [band[1], band[2]] : [at(boxes[0], 0.5, 0.06), at(boxes[1], 0.5, 0.06)];
  // Behind white words.
  const deep = light
    ? [hover, primary].sort((a, b) => luminance(a) - luminance(b))
    : [at(main, 0.36, 0.09), at(main, 0.43, 0.09)];
  const muted = base.muted;

  return {
    // Page and boxes
    background: page,
    ground: page,
    frame: page,
    surface,
    "surface-muted": muted,
    "table-head": muted,
    mist: light ? page : base.header,
    sky: muted,
    "card-edge": border,
    border,
    input: base.input,
    "shadow-md": `0 1px 2px ${shadow(0.05)}, 0 8px 24px -12px ${shadow(light ? 0.16 : 0.7)}`,
    "shadow-lg": `0 24px 48px -20px ${shadow(light ? 0.35 : 0.7)}`,
    // Header, Home and the strips of the boxes
    header: base.header,
    "header-foreground": ink,
    "home-band": gradient("180deg", band),
    "box-peach": boxes[0],
    "box-mauve": boxes[1],
    "box-cream": boxes[2],
    "search-hint": light ? "#757575" : quiet,
    sidebar: light ? ink : base.header,
    "sidebar-foreground": light ? WHITE : ink,
    "sidebar-muted": light ? at(ink, 0.83, 0.025) : quiet,
    "sidebar-active": accent,
    "sidebar-active-foreground": onAccent,
    // Words, buttons, picks and focus
    foreground: ink,
    "muted-foreground": quiet,
    "accent-text": primary,
    primary,
    "primary-hover": hover,
    "primary-foreground": onPrimary,
    cta,
    "cta-hover": ctaHover,
    "cta-foreground": recipe.button ? at(main, 0.24, 0.04) : onPrimary,
    "rim-shadow": edge,
    "rim-shadow-hover": edge,
    accent,
    "accent-foreground": onAccent,
    highlight: bar,
    tint,
    "tint-foreground": light ? deep[0] : at(main, 0.9, 0.05),
    "tint-ink": primary,
    ink,
    "ink-foreground": light ? WHITE : page,
    "ink-muted": light ? at(ink, 0.83, 0.025) : at(main, 0.5, 0.03),
    ring: light ? primary : hover,
    info,
    "neutral-tint": light ? at(support, 0.94, 0.014) : at(main, 0.33, 0.03),
    "neutral-foreground": light ? ink : at(main, 0.92, 0.014),
    // Charts and the frame of the rota
    "chart-line": bar,
    "chart-highlight": ink,
    "chart-track": track,
    "rota-head": boxes[0],
    "rota-today": light ? at(support, 0.965, 0.03) : mixOver(boxes[2], surface, 0.5),
    "rota-mark": light ? bar : primary,
    // Bands, strips and Manager Assistant
    hero: deep[1],
    "hero-foreground": WHITE,
    "hero-wash": gradient("100deg", [surface, muted]),
    "gradient-word": gradient("100deg", [ink, ink]),
    band: gradient("100deg", deep),
    "strip-1": gradient("90deg", strip),
    "strip-2": gradient("90deg", [strip[1], strip[0]]),
    "strip-3": gradient("90deg", [boxes[2], strip[0]]),
    "strip-4": gradient("90deg", [strip[1], boxes[2]]),
    "icon-disc": gradient("135deg", deep),
    "sea-glass": accent,
    "ai-surface": surface,
    "ai-edge": light ? band[2] : at(main, 0.62, 0.07),
    "ai-chip": tint,
    "ai-border": gradient("135deg", strip),
    "ai-wave-1": boxes[2],
    "ai-wave-2": boxes[0],
    // Plain buttons and panels
    "panel-glass-shadow": `0 10px 24px -20px ${shadow(light ? 0.3 : 0.7)}`,
    "panel-glass-edge": border,
    "glass-fill-top": light ? WHITE : muted,
    "glass-fill-bottom": light ? WHITE : muted,
    "glass-fill-hover-top": light ? muted : tint,
    "glass-fill-hover-bottom": light ? muted : tint,
    "glass-edge": border,
    // The 3D edge of the cards on a computer: the same depth as Sunrise's
    "raise-shade": light ? shadow(0.3) : "rgb(0 0 0 / 0.6)",
    "raise-into": light ? at(ink, 0.42, 0.06) : WHITE,
    // Sheets and panels that slide in
    "sheet-shadow": light ? shadow(0.25) : "rgb(0 0 0 / 0.4)",
    "sheet-backdrop": light ? shadow(0.45) : "rgb(0 0 0 / 0.55)",
    // Phones: the light behind the page, and the 3D symbols in silver (their own colours are Sunrise's)
    "phone-glow-1": band[2],
    "phone-glow-2": band[1],
    "phone-glow-3": band[0],
    "phone-bar-shadow": `0 10px 28px -8px ${shadow(light ? 0.32 : 0.6)}, 0 2px 6px ${shadow(light ? 0.1 : 0.3)}`,
    "phone-symbol-shadow": light
      ? `grayscale(1) drop-shadow(0 0 0.5px ${shadow(0.55)}) drop-shadow(0 2.5px 2.5px ${shadow(0.26)})`
      : `grayscale(1) drop-shadow(0 3px 3px ${shadow(0.4)})`,
  };

  function lightBase() {
    // Green, amber and red words sit on the strips (a total row, a figure card).
    const boxes = recipe.boxes.map((b) =>
      until(shade(b), 1, (c) => statusWords.every((s) => contrast(s, c) >= 4.5)),
    );
    const band = recipe.band.map(shade);
    const page = recipe.page ? shade(recipe.page) : at(support, 0.985, 0.007);
    const muted = at(support, 0.965, 0.014);
    const ink = recipe.ink ? shade(recipe.ink) : at(main, 0.27, 0.05);
    const tint = at(main, 0.935, 0.03);
    const grounds = [WHITE, page, muted, ...boxes];
    const washes = statusWords.flatMap((s) => [mixOver(s, page, 0.09), mixOver(s, WHITE, 0.09)]);
    const linkGrounds = [...grounds, ...washes, tint, band[0]];
    const primary = until(
      strong,
      -1,
      (c) => clearOfRed(c) && linkGrounds.every((g) => contrast(c, g) >= (pale ? 5 : 4.5)),
    );
    const depth = lch(primary)[0];
    return {
      surface: WHITE,
      page,
      muted,
      ink,
      tint,
      boxes,
      band,
      primary,
      hover: recipe.hover
        ? shade(recipe.hover)
        : at(primary, depth < 0.36 ? depth + 0.1 : depth - 0.08),
      onPrimary: WHITE,
      quiet: until(at(ink, 0.5, 0.03), -1, (c) =>
        [...grounds, band[0]].every((g) => contrast(c, g) >= 4.5),
      ),
      border: at(support, 0.885, 0.028),
      input: until(at(ink, 0.6, 0.03), -1, (c) => contrast(c, muted) >= 3.2),
      header: band[0],
    };
  }

  function darkBase() {
    const night = recipe.night;
    let primary = night ? shade(night) : at(main, 0.82, 0.095, lch(main)[1] < 0.06 ? 1.6 : 1);
    if (!clearOfRed(primary)) primary = at(main, 0.9, 0.012);
    const quiet = at(main, 0.8, 0.025);
    return {
      surface: at(main, 0.245, 0.026),
      page: at(main, 0.2, 0.022),
      muted: at(main, 0.285, 0.03),
      ink: at(main, 0.955, 0.012),
      tint: at(main, 0.32, 0.045),
      boxes: recipe.boxes.map((b, i) => {
        const from = source(b);
        const cream = lch(from)[0] > 0.7 && night !== undefined;
        return at(from, [0.34, 0.31, 0.325][i], 0.045, cream ? 0.9 : 1.6);
      }),
      // A cream goes muddy when it is dark: the main colour instead.
      band: recipe.band.map((b, i) => {
        const from = source(b);
        return at(lch(from)[0] > 0.7 ? main : from, [0.27, 0.32, 0.37][i], 0.055, 1.6);
      }),
      primary,
      hover: at(primary, Math.min(0.95, lch(primary)[0] + 0.06)),
      onPrimary: at(main, 0.2, 0.03),
      quiet,
      border: at(main, 0.37, 0.034),
      input: at(main, 0.65, 0.03),
      header: at(main, 0.215, 0.026),
    };
  }

  /**
   * An ordinary bar: 3:1 from the card, from its track and from the second series, and well clear
   * of danger red, so a bar never looks like bad news. The last choice is a grey of the main colour.
   */
  function chartBar(): string {
    for (const [from, chroma] of [
      ...recipe.chart.map((c) => [c, 0.14] as const),
      [main, 0.015] as const,
    ]) {
      const vivid = luminance(from) > 0.4 ? 1.3 : 1;
      for (let i = 0; i < 110; i++) {
        const c = at(from, light ? 0.72 - i * 0.004 : 0.45 + i * 0.004, chroma, vivid);
        if (![surface, track, ink].every((x) => contrast(c, x) >= 3.05)) continue;
        if (chroma < 0.02 || clearOfRed(c, 30)) return c;
        break;
      }
    }
    throw new Error("No readable chart bar");
  }
}
