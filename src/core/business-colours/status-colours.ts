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
    "danger-tint": "#fdecea",
    "warning-tint": "#fdeadd",
    "success-tint": "#e1f3e6",
    "chart-covers": "#b85a2b",
  },
  dark: {
    danger: "#ffb3ab",
    "danger-solid": "#c42b23",
    warning: "#ffbd8f",
    success: "#9be0b4",
    "danger-tint": "#4f2320",
    "warning-tint": "#4a2f1c",
    "success-tint": "#213b2c",
    "chart-covers": "#f0b48f",
  },
} as const;
