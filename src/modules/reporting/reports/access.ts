import type { PropertyLimits, WorkArea } from "@/core/department-limits";
import type { ReportScope } from "./context";

/**
 * Whether a report is this person's to see for the chosen property. "notYours": the figures
 * exist and belong to another department; "failed": it could not be checked. Neither is a report
 * full of zeros. For "all properties" the scope is narrowed to the ones it is theirs at.
 */
export type ReportAccess =
  { state: "open"; scope: ReportScope } | { state: "notYours" } | { state: "failed" };

export function reportAccess(
  def: { area?: WorkArea },
  limits: PropertyLimits,
  scope: ReportScope,
): ReportAccess {
  const area = def.area;
  if (!area) return { state: "open", scope };
  if (limits.failed) return { state: "failed" };
  const locations = scope.locations.filter((l) => limits.covers(area, l.id));
  if (locations.length === scope.locations.length && locations.length > 0)
    return { state: "open", scope };
  if (locations.length === 0) return { state: "notYours" };
  return {
    state: "open",
    scope: { ...scope, locations, propertyLabel: locations.map((l) => l.name).join(", ") },
  };
}
