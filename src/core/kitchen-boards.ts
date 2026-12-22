import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { getLogger } from "@/lib/log";
import { can, type Workspace } from "./tenancy";

export type KitchenBoards = {
  /** The check itself failed: nothing may be changed, and the screen must say so. */
  failed: boolean;
  prep: boolean;
  eightySix: boolean;
};

/** Where the person's departments let them change the boards; at most one call per request. */
const boardPlaces = cache(async (organisationId: string) => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_kitchen_board_locations", {
    p_org: organisationId,
  });
  if (error) getLogger().error("kitchen_boards.load_failed", { code: error.code });
  return { rows: data ?? [], failed: Boolean(error) };
});

/**
 * Whether the person's departments let them change the prep lists and the 86 board at a property
 * (public.my_kitchen_board_locations). Permissions are checked separately. Presentation only: the
 * database checks every write again. No call for people with access to all departments.
 */
export const kitchenBoards = cache(
  async (ws: Workspace, locationId: string): Promise<KitchenBoards> => {
    if (coversProperty(ws, locationId)) return { failed: false, prep: true, eightySix: true };
    const { rows, failed } = await boardPlaces(ws.organisation.id);
    const row = rows.find((r) => r.location_id === locationId);
    return { failed, prep: row?.prep ?? false, eightySix: row?.eighty_six ?? false };
  },
);

/**
 * Whether the kitchen's work is the person's at a property (null: at any property): they cover the
 * whole property, work in its kitchen, or it has no kitchen department. The same set as the prep
 * lists use (private.rls_department_kind_or_absent_locations('kitchen')), whatever module is on.
 */
export async function kitchenWork(
  ws: Workspace,
  locationId: string | null,
): Promise<{ covered: boolean; failed: boolean }> {
  if (coversProperty(ws, locationId)) return { covered: true, failed: false };
  const { rows, failed } = await boardPlaces(ws.organisation.id);
  return {
    covered: rows.some((r) => r.prep && (locationId === null || r.location_id === locationId)),
    failed,
  };
}

function coversProperty(ws: Workspace, locationId: string | null): boolean {
  return (
    can(ws, "locations.access_all") ||
    can(ws, "departments.access_all") ||
    (locationId === null
      ? ws.wholePropertyLocationIds.size > 0
      : ws.wholePropertyLocationIds.has(locationId))
  );
}
