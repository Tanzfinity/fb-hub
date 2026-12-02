/** The department colours a business can choose from (see globals.css and DESIGN_SYSTEM.md). */
export const DEPARTMENT_COLOURS = [
  "teal",
  "blue",
  "violet",
  "pink",
  "red",
  "orange",
  "amber",
  "green",
  "slate",
] as const;
export type DepartmentColour = (typeof DEPARTMENT_COLOURS)[number];

export const isDepartmentColour = (v: unknown): v is DepartmentColour =>
  typeof v === "string" && (DEPARTMENT_COLOURS as readonly string[]).includes(v);

/** CSS class that sets --dept for a department colour (slate when unknown). */
export const deptClass = (colour: string | null | undefined) =>
  `dept-${isDepartmentColour(colour) ? colour : "slate"}`;

/** A sensible starting colour for a new department of a given kind. */
export function defaultColourForKind(kind: string): DepartmentColour {
  const map: Record<string, DepartmentColour> = {
    kitchen: "orange",
    bar: "violet",
    foh: "teal",
    events: "green",
    management: "red",
    housekeeping: "blue",
    reception: "pink",
    maintenance: "amber",
  };
  return map[kind] ?? "slate";
}
