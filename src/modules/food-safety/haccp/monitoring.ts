import type { CcpLinkType } from "./template";

/**
 * What to show for a control point's records in a period. A control point with no records linked
 * has nothing to show, which is not the same as "no problems". Deliveries are counted by what was
 * rejected: there is no number of deliveries that were due.
 */
export function monitoringShown(
  links: { type: CcpLinkType }[],
  m: { expected: number; problems: number },
): "unlinked" | "deliveries" | "nothing_due" | "records" {
  if (!links.length) return "unlinked";
  if (links.every((l) => l.type === "deliveries")) return "deliveries";
  return m.expected || m.problems ? "records" : "nothing_due";
}
