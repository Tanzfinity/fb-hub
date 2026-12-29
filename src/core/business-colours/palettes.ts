/**
 * The owner's 17 palettes (29/12/2026) and what each colour does. `colours` are the owner's own
 * values and are never altered. A `Shade` is derived from one of them: its hue at another lightness.
 * Names are in the messages file (`settings.colours.palettes`).
 */

/** The owner's colour itself, or [colour, lightness 0 to 1, chroma]. `keep` keeps its own chroma. */
export type Shade = string | readonly [string, number, number | "keep"];

export type Recipe = {
  /** Links, focus, and buttons unless `button` is set. */
  main: Shade;
  /** Words; a dark shade of `main` when left out. */
  ink?: Shade;
  hover?: Shade;
  /** A pale button that carries dark words. */
  button?: string;
  /** Buttons and links in dark, where a light red would pass for an error. */
  night?: Shade;
  /** The ground of the page. */
  page?: Shade;
  /** The three strips of the boxes. */
  boxes: readonly [Shade, Shade, Shade];
  /** Home's band, top to bottom. */
  band: readonly [Shade, Shade, Shade];
  /** Small solid spots, such as the picture of a person. */
  accent: Shade;
  /** Ordinary chart bars: the first that stays clear of danger red. */
  chart: readonly string[];
  /** How much stronger a pale `main` becomes when it is made darker. */
  vivid?: number;
};

export type Palette = Recipe & { colours: readonly string[] };

export const PALETTES = {
  "wine-peach": {
    colours: ["#59171b", "#fed7b8"],
    main: "#59171b",
    night: "#fed7b8",
    ink: "#59171b",
    boxes: ["#fed7b8", ["#59171b", 0.925, 0.03], ["#fed7b8", 0.955, 0.025]],
    band: [["#fed7b8", 0.965, 0.03], "#fed7b8", ["#59171b", 0.79, 0.08]],
    accent: "#fed7b8",
    chart: ["#fed7b8"],
  },
  "pearl-winter": {
    colours: ["#d8d2c8", "#b8c4c9", "#879ba7", "#f2eee7", "#a99c91"],
    main: "#879ba7",
    page: ["#f2eee7", 0.975, 0.008],
    boxes: ["#d8d2c8", "#b8c4c9", "#f2eee7"],
    band: ["#f2eee7", "#d8d2c8", "#b8c4c9"],
    accent: "#a99c91",
    chart: ["#879ba7"],
  },
  "mulled-wine": {
    colours: ["#4c172a", "#70283c", "#934a4d", "#b98a70", "#e1cdb7"],
    main: "#70283c",
    night: "#e1cdb7",
    hover: "#4c172a",
    ink: "#4c172a",
    boxes: ["#e1cdb7", ["#934a4d", 0.9, 0.026], ["#b98a70", 0.93, 0.03]],
    band: [["#e1cdb7", 0.95, 0.025], "#e1cdb7", "#b98a70"],
    accent: "#b98a70",
    chart: ["#b98a70"],
  },
  "ocean-breeze": {
    colours: ["#dff7ff", "#7fcdff"],
    main: "#7fcdff",
    boxes: ["#dff7ff", ["#7fcdff", 0.89, 0.07], ["#dff7ff", 0.94, 0.03]],
    band: [["#dff7ff", 0.985, 0.012], "#dff7ff", "#7fcdff"],
    accent: "#7fcdff",
    chart: ["#7fcdff"],
  },
  "pearl-mauve": {
    colours: ["#fdfcfb", "#d8bfd8"],
    main: "#d8bfd8",
    page: "#fdfcfb",
    boxes: ["#d8bfd8", ["#d8bfd8", 0.93, 0.025], ["#d8bfd8", 0.89, 0.035]],
    band: ["#fdfcfb", ["#d8bfd8", 0.92, 0.028], "#d8bfd8"],
    accent: "#d8bfd8",
    chart: ["#d8bfd8"],
    vivid: 1.7,
  },
  "eucalyptus-glow": {
    colours: ["#f4efe6", "#a7c4a0"],
    main: "#a7c4a0",
    page: ["#f4efe6", 0.98, 0.008],
    boxes: ["#a7c4a0", "#f4efe6", ["#a7c4a0", 0.9, 0.04]],
    band: ["#f4efe6", ["#a7c4a0", 0.9, 0.035], "#a7c4a0"],
    accent: "#a7c4a0",
    chart: ["#a7c4a0"],
  },
  "dreamy-periwinkle": {
    colours: ["#e7d8ff", "#b8c0ff"],
    main: "#b8c0ff",
    boxes: ["#e7d8ff", "#b8c0ff", ["#e7d8ff", 0.945, 0.025]],
    band: [["#e7d8ff", 0.965, 0.018], "#e7d8ff", "#b8c0ff"],
    accent: "#b8c0ff",
    chart: ["#b8c0ff"],
    vivid: 1.4,
  },
  "mint-lagoon": {
    colours: ["#dff6f0", "#6dd5c4"],
    main: "#6dd5c4",
    boxes: ["#dff6f0", ["#6dd5c4", 0.89, 0.06], ["#dff6f0", 0.935, 0.035]],
    band: [["#dff6f0", 0.985, 0.01], "#dff6f0", "#6dd5c4"],
    accent: "#6dd5c4",
    chart: ["#6dd5c4"],
  },
  "elite-blue": {
    colours: ["#0251b0", "#d1ff42", "#c7d1dd"],
    main: "#0251b0",
    boxes: ["#c7d1dd", ["#d1ff42", 0.955, 0.075], ["#0251b0", 0.93, 0.035]],
    band: [["#c7d1dd", 0.97, 0.008], "#c7d1dd", ["#0251b0", 0.79, 0.09]],
    accent: "#d1ff42",
    chart: ["#0251b0"],
  },
  bordo: {
    colours: ["#6c151e", "#0f3d3a", "#f5dabf"],
    main: "#6c151e",
    night: "#f5dabf",
    ink: "#0f3d3a",
    boxes: ["#f5dabf", ["#0f3d3a", 0.9, 0.03], ["#f5dabf", 0.955, 0.022]],
    band: [["#f5dabf", 0.965, 0.022], "#f5dabf", ["#0f3d3a", 0.8, 0.045]],
    accent: "#f5dabf",
    chart: ["#f5dabf"],
  },
  "dutch-white": {
    colours: ["#f7e5c1", "#b8a85d", "#1c393f"],
    main: "#1c393f",
    night: "#f7e5c1",
    ink: "#1c393f",
    boxes: ["#f7e5c1", ["#b8a85d", 0.88, 0.06], ["#1c393f", 0.92, 0.02]],
    band: [["#f7e5c1", 0.97, 0.02], "#f7e5c1", "#b8a85d"],
    accent: "#b8a85d",
    chart: ["#b8a85d"],
  },
  "deep-green": {
    colours: ["#30360e", "#787f56", "#e2d4b9"],
    main: "#30360e",
    night: "#e2d4b9",
    ink: "#30360e",
    boxes: ["#e2d4b9", ["#787f56", 0.88, 0.045], ["#e2d4b9", 0.935, 0.022]],
    band: [["#e2d4b9", 0.955, 0.02], "#e2d4b9", ["#787f56", 0.76, 0.06]],
    accent: "#e2d4b9",
    chart: ["#787f56"],
  },
  "mushroom-brown": {
    colours: ["#705a4c", "#a38f82"],
    main: "#705a4c",
    night: ["#a38f82", 0.84, 0.03],
    boxes: [
      ["#a38f82", 0.88, 0.022],
      ["#a38f82", 0.93, 0.016],
      ["#705a4c", 0.905, 0.03],
    ],
    band: [["#a38f82", 0.955, 0.012], ["#a38f82", 0.87, 0.022], "#a38f82"],
    accent: "#a38f82",
    chart: ["#a38f82"],
  },
  "dark-merlot": {
    colours: ["#462b30", "#9b5f6e"],
    main: "#462b30",
    night: ["#9b5f6e", 0.86, 0.035],
    hover: ["#9b5f6e", 0.46, "keep"],
    ink: "#462b30",
    boxes: [
      ["#9b5f6e", 0.88, 0.04],
      ["#9b5f6e", 0.935, 0.022],
      ["#462b30", 0.9, 0.02],
    ],
    band: [
      ["#9b5f6e", 0.96, 0.014],
      ["#9b5f6e", 0.88, 0.04],
      ["#9b5f6e", 0.75, 0.075],
    ],
    accent: ["#9b5f6e", 0.75, 0.075],
    chart: ["#9b5f6e"],
  },
  "smoky-grey": {
    colours: ["#bbc4cb", "#676662"],
    // #676662 itself looks like a button that is switched off, so the button is a darker shade.
    main: ["#676662", 0.36, "keep"],
    ink: ["#676662", 0.26, "keep"],
    boxes: ["#bbc4cb", ["#676662", 0.9, "keep"], ["#bbc4cb", 0.93, 0.012]],
    band: [["#bbc4cb", 0.96, 0.008], ["#bbc4cb", 0.88, 0.014], "#bbc4cb"],
    accent: "#bbc4cb",
    chart: ["#676662"],
  },
  "cocoa-brown": {
    colours: ["#6f512f", "#d0c7b6"],
    main: "#6f512f",
    night: "#d0c7b6",
    boxes: ["#d0c7b6", ["#6f512f", 0.91, 0.035], ["#d0c7b6", 0.935, 0.016]],
    band: [["#d0c7b6", 0.96, 0.012], "#d0c7b6", ["#6f512f", 0.76, 0.06]],
    accent: "#d0c7b6",
    chart: ["#6f512f"],
  },
  "golden-amber": {
    colours: ["#f8b936", "#c39f85"],
    main: "#c39f85",
    button: "#f8b936",
    night: "#f8b936",
    boxes: [
      ["#f8b936", 0.91, 0.085],
      ["#c39f85", 0.91, 0.03],
      ["#f8b936", 0.96, 0.035],
    ],
    band: [["#f8b936", 0.97, 0.03], ["#f8b936", 0.9, 0.095], "#f8b936"],
    accent: "#f8b936",
    chart: ["#c39f85"],
  },
} as const satisfies Record<string, Palette>;

export type PaletteId = keyof typeof PALETTES;

/** In the owner's order. */
export const PALETTE_IDS = Object.keys(PALETTES) as PaletteId[];

/** Only the list's own names: "constructor" is not a palette. */
export const isPaletteId = (value: unknown): value is PaletteId =>
  typeof value === "string" && Object.hasOwn(PALETTES, value);
