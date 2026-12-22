import "server-only";
import { kitchenWork } from "@/core/kitchen-boards";
import { can, type Workspace } from "@/core/tenancy";

export type SetupAccess = {
  allowed: boolean;
  /** Why somebody who holds food_safety.manage may not change things here; null when nothing to say. */
  note: "kitchen" | "failed" | null;
};

/**
 * Whether the person may change food-safety set-up (equipment, the cleaning schedule and the HACCP
 * plan) at a property; null asks about any property, for the suppliers the whole business shares.
 * Presentation only: private.fs_can_at() and the table policies decide.
 */
export async function setupAccess(ws: Workspace, locationId: string | null): Promise<SetupAccess> {
  if (!can(ws, "food_safety.manage")) return { allowed: false, note: null };
  const { covered, failed } = await kitchenWork(ws, locationId);
  if (covered) return { allowed: true, note: null };
  return { allowed: false, note: failed ? "failed" : "kitchen" };
}
