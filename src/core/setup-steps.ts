/**
 * The modules step of the "Getting started" card. A business with nothing granted cannot
 * switch modules on yet, so the step asks it to agree its plan with Taventra Hub instead.
 */
export function modulesSetupStep(counts: { granted: number; enabled: number }): {
  label: "setupPlan" | "setupModules";
  done: boolean;
} {
  if (counts.enabled > 0) return { label: "setupModules", done: true };
  return { label: counts.granted > 0 ? "setupModules" : "setupPlan", done: false };
}
