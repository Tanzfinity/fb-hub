/**
 * Which way a chart's bar stands, for its light and shade (`raised.css`, from 768 px). The shade is
 * drawn inside the bar: its height, place and colour stay the figure's. Nothing for a bar of 0.
 */
export function bar3d(value: number | null, kind: "column" | "row" = "column") {
  if (!value) return undefined;
  if (kind === "row") return "row" as const;
  return value > 0 ? ("up" as const) : ("down" as const);
}
