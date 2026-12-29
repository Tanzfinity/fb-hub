import { mixOver } from "@/lib/contrast";
import type { BusinessColours } from "./choice";
import { STATUS } from "./status-colours";
import { themeTokens, type Mode, type ThemeTokens } from "./theme";

/** The three colours of Sunrise's tile in Settings, Colours. */
export const SUNRISE_COLOURS = ["#7b3f66", "#ffd3b6", "#d8bfd8"] as const;

/** Sunrise's own values for the preview in Settings. `theme.test.ts` holds them to globals.css. */
export const SUNRISE = {
  light: {
    background: "#fffbf7",
    surface: "#ffffff",
    border: "#f0ddd6",
    header: "#fff4e3",
    "home-band": "linear-gradient(180deg, #fff4e3, #ffd3b6, #d8bfd8)",
    "box-peach": "#ffe4d1",
    "box-mauve": "#f3e6f3",
    foreground: "#3f2434",
    "muted-foreground": "#6c5663",
    "accent-text": "#7b3f66",
    cta: "#7b3f66",
    "cta-foreground": "#ffffff",
    "chart-line": "#b0668f",
    "chart-track": "#f8e9ea",
    "rim-shadow": "none",
  },
  dark: {
    background: "#1e141b",
    surface: "#2a1d26",
    border: "#4a3642",
    header: "#241820",
    "home-band": "linear-gradient(180deg, #33231f, #4a2d2b, #432f49)",
    "box-peach": "#4a2f28",
    "box-mauve": "#3d2c44",
    foreground: "#f8ecee",
    "muted-foreground": "#cbb3bf",
    "accent-text": "#e6a9ce",
    cta: "#e6a9ce",
    "cta-foreground": "#2b1524",
    "chart-line": "#b5698f",
    "chart-track": "#3a2834",
    "rim-shadow": "none",
  },
} as const satisfies Record<Mode, ThemeTokens>;

/** Everything the preview needs, whatever the page round it is wearing. Null is Sunrise. */
export function previewTokens(choice: BusinessColours | null, mode: Mode): ThemeTokens {
  const colours: ThemeTokens = choice ? themeTokens(choice, mode) : SUNRISE[mode];
  const status: ThemeTokens = {};
  for (const name of ["success", "warning", "danger"] as const) {
    status[name] = STATUS[mode][name];
    status[`${name}-tint`] = mixOver(STATUS[mode][name], colours.surface, 0.09);
  }
  return { ...colours, ...status };
}

/** What the device's colour picker opens on before a colour is chosen. */
export const COLOUR_PICKER_START = "#ffffff";
