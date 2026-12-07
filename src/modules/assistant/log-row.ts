import type { Outcome } from "./constants";

/** The `ListRow` tone for a log entry; the outcome is also shown as a word. */
export function logRowTone(outcome: Outcome): "accent" | "warning" | "danger" | "neutral" {
  if (outcome === "answered") return "accent";
  if (outcome === "no_source" || outcome === "safety") return "warning";
  if (outcome === "error") return "danger";
  return "neutral";
}
