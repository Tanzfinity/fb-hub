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

/**
 * Whether the person's departments let them change the prep lists and the 86 board at a property
 * (public.my_kitchen_board_locations). Permissions are checked separately. Presentation only: the
 * database checks every write again. No call for people with access to all departments.
 */
export const kitchenBoards = cache(
  async (ws: Workspace, locationId: string): Promise<KitchenBoards> => {
    if (
      can(ws, "locations.access_all") ||
      can(ws, "departments.access_all") ||
      ws.wholePropertyLocationIds.has(locationId)
    )
      return { failed: false, prep: true, eightySix: true };
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("my_kitchen_board_locations", {
      p_org: ws.organisation.id,
    });
    if (error) getLogger().error("kitchen_boards.load_failed", { code: error.code });
    const row = (data ?? []).find((r) => r.location_id === locationId);
    return {
      failed: Boolean(error),
      prep: row?.prep ?? false,
      eightySix: row?.eighty_six ?? false,
    };
  },
);
