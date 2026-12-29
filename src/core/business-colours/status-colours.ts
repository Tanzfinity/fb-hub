/**
 * Sunrise's own status colours, which no business changes. The colour sum keeps words readable
 * beside them and buttons away from them. `theme.test.ts` holds them to globals.css.
 */
export const STATUS = {
  light: {
    danger: "#b42318",
    "danger-solid": "#c42b23",
    warning: "#9a3d0c",
    success: "#0b6b4f",
    "chart-covers": "#b85a2b",
  },
  dark: {
    danger: "#ffb3ab",
    "danger-solid": "#c42b23",
    warning: "#ffbd8f",
    success: "#9be0b4",
    "chart-covers": "#f0b48f",
  },
} as const;
