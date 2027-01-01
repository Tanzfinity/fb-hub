import "server-only";
import type { Supabase } from "@/core/server-action";
import type { Workspace } from "@/core/tenancy";
import { propertyLimits } from "@/core/property-limits";
import { workspaceAt } from "@/core/department-limits";
import { can, requirePermission } from "@/core/tenancy";
import { fetchAll } from "@/lib/supabase/fetch-all";
import type { StockCategory, StockUnit } from "./constants";
import type { OpenOrder } from "./orders";

/**
 * Opens a stock page for whoever counts or manages stock. Anyone else may read nothing of it in the
 * database, and the page would say "No stock items yet", or that stock could not be loaded.
 */
export function requireStock(ws: Workspace) {
  if (!can(ws, "stock.manage")) requirePermission(ws, "stock.count");
}

export type StockItem = {
  id: string;
  location_id: string;
  name: string;
  category: StockCategory;
  unit: StockUnit;
  storage_area: string | null;
  supplier_id: string | null;
  supplier_code: string | null;
  par_level: number | null;
  reorder_level: number | null;
  on_hand: number;
  last_counted_at: string | null;
  archived_at: string | null;
};

export const ITEM_COLUMNS =
  "id, location_id, name, category, unit, storage_area, supplier_id, supplier_code, par_level, reorder_level, on_hand, last_counted_at, archived_at";

/** Whether stock.manage counts at a property (null: at any), for pages that do not list stock. */
export async function stockAccess(ws: Workspace, locationId: string | null) {
  const limits = await propertyLimits(ws);
  const at = workspaceAt(ws, limits, locationId);
  return {
    here: at.ws,
    manager: can(at.ws, "stock.manage"),
    limit: at.limited("stock") ? { failed: limits.failed } : null,
    limits,
  };
}

/**
 * Stock items the person can see (one property or all of theirs), with the cost per
 * unit for stock managers (null for everyone else), and the organisation's suppliers.
 */
export async function loadStock(
  ws: Workspace,
  supabase: Supabase,
  opts: { locationId: string | null; archived?: boolean },
) {
  // stock.manage counts for the kitchen, the bar and whole-property people (st_can in the database).
  const limits = await propertyLimits(ws);
  const at = workspaceAt(ws, limits, opts.locationId);
  const manager = can(at.ws, "stock.manage");
  const items = () => {
    let q = supabase
      .from("st_items")
      .select(ITEM_COLUMNS)
      .eq("organisation_id", ws.organisation.id);
    if (opts.locationId) q = q.eq("location_id", opts.locationId);
    q = opts.archived ? q.not("archived_at", "is", null) : q.is("archived_at", null);
    return q.order("name").order("id");
  };
  const page = (from: number, to: number) =>
    items()
      .range(from, to)
      .then(({ data, error }) => ({ data: (data ?? null) as StockItem[] | null, error }));
  const [rows, costs, suppliers] = await Promise.all([
    fetchAll<StockItem>(page),
    manager
      ? fetchAll<{ item_id: string; unit_cost_pence: number; unit_cost_exact: number }>(
          (from, to) =>
            supabase
              .rpc("st_item_costs", {
                p_organisation_id: ws.organisation.id,
                p_location_id: opts.locationId,
              })
              .order("item_id")
              .range(from, to),
        )
      : Promise.resolve({
          data: [] as { item_id: string; unit_cost_pence: number; unit_cost_exact: number }[],
          error: null,
        }),
    supabase
      .from("suppliers")
      .select("id, name, archived_at")
      .eq("organisation_id", ws.organisation.id)
      .order("name"),
  ]);
  // In pence, and not always whole: 0.4 is £4.00 for 1,000 g.
  const cost = new Map(
    (costs.data ?? []).map((c) => [c.item_id, Number(c.unit_cost_exact ?? c.unit_cost_pence)]),
  );
  return {
    manager,
    /** The workspace with the permissions that count here, for tabs and buttons. */
    here: at.ws,
    /** Holds stock.manage, but not for this property; or null. */
    limit: at.limited("stock") ? { failed: limits.failed } : null,
    failed: !!rows.error || !!costs.error || !!suppliers.error,
    items: (rows.data ?? []).map((r) => ({
      ...r,
      on_hand: Number(r.on_hand),
      par_level: r.par_level === null ? null : Number(r.par_level),
      reorder_level: r.reorder_level === null ? null : Number(r.reorder_level),
      unit_cost_pence: manager ? (cost.get(r.id) ?? 0) : null,
    })),
    suppliers: suppliers.data ?? [],
  };
}

export type LoadedItem = Awaited<ReturnType<typeof loadStock>>["items"][number];

/** Orders with something still to come at one property. */
export async function loadOpenOrders(ws: Workspace, supabase: Supabase, locationId: string) {
  const { data, error } = await supabase.rpc("st_open_orders", {
    p_organisation_id: ws.organisation.id,
    p_location_id: locationId,
  });
  // 42501: stock at this property is not theirs to see. That is an answer, not a fault.
  return {
    orders: (data ?? []) as unknown as OpenOrder[],
    failed: !!error && error.code !== "42501",
  };
}
