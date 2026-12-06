import { z } from "zod";
import { uuidSchema } from "./schemas";

/** The value of the scope cookie when someone chose "All properties". */
export const ALL_PROPERTIES = "all";

type PropertyLike = { id: string };

/**
 * Which properties the overview covers. "All properties" only counts when it
 * was chosen and the person has two or more properties; otherwise it is the
 * current one (or none).
 */
export function resolveScope(
  saved: string | undefined,
  current: PropertyLike | null,
  properties: PropertyLike[],
): { mode: "one" | "all"; locationIds: string[] } {
  if (saved === ALL_PROPERTIES && properties.length > 1)
    return { mode: "all", locationIds: properties.map((p) => p.id) };
  return { mode: "one", locationIds: current ? [current.id] : [] };
}

const choiceSchema = z.union([z.literal(ALL_PROPERTIES), uuidSchema]);

/**
 * A property switch choice: the literal "all", or the id of a property the
 * person can use. Anything else is ignored.
 */
export function parsePropertyChoice(
  value: unknown,
  allowedIds: readonly string[],
): { kind: "all" } | { kind: "one"; id: string } | null {
  const choice = choiceSchema.safeParse(value);
  if (!choice.success) return null;
  if (choice.data === ALL_PROPERTIES) return { kind: "all" };
  return allowedIds.includes(choice.data) ? { kind: "one", id: choice.data } : null;
}
