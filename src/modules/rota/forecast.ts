/**
 * Demand forecast helpers. The forecast is what the manager types in (expected
 * covers); suggested hours are covers ÷ covers served per staff hour, rounded
 * to the half hour. A guide only, never applied to the rota automatically.
 */
export function suggestedHours(covers: number | null, coversPerHour: number | null) {
  if (covers === null || covers === undefined || !coversPerHour || coversPerHour <= 0) return null;
  return Math.round((covers / coversPerHour) * 2) / 2;
}

/** Budget variance: positive means over budget. */
export function variance(actual: number, budget: number | null) {
  if (budget === null || budget === undefined) return null;
  return Math.round((actual - budget) * 100) / 100;
}
