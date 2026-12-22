import { withPermissions } from "./department-cover";
import type { PermissionKey } from "./permissions";
import type { Workspace } from "./tenancy";

/**
 * Work that belongs to certain departments, as public.my_property_limits() answers for each
 * property: the whole property's money, stock and costs, repairs, the refusals log, licences,
 * the whole rota, events, housekeeping and the spa. Never a department or role name.
 */
export type WorkArea =
  | "whole_property"
  | "stock"
  | "maintenance"
  | "refusals"
  | "licences"
  | "rota_property"
  | "events"
  | "housekeeping"
  | "spa";

export type PropertyLimits = {
  /** The check itself failed: nothing is covered, and the screen must say so. */
  failed: boolean;
  /** Covers every property in use, so business-wide settings such as shared checklists. */
  wholeBusiness: boolean;
  /** Whether the area is this person's work at the property (null: at any property). */
  covers: (area: WorkArea, locationId: string | null) => boolean;
};

export type LimitRow = { location_id: string; whole_business: boolean } & Record<WorkArea, boolean>;

export function limitsFrom(
  source: { everything: true } | { rows: LimitRow[] } | { failed: true },
): PropertyLimits {
  if ("everything" in source) return { failed: false, wholeBusiness: true, covers: () => true };
  const rows = "rows" in source ? source.rows : [];
  return {
    failed: "failed" in source,
    wholeBusiness: rows.some((r) => r.whole_business),
    covers: (area, id) => rows.some((r) => r[area] && (id === null || r.location_id === id)),
  };
}

/** The permission that counts only where the area is the person's work. */
const AREA_PERMISSION = {
  whole_property: "takings.manage",
  stock: "stock.manage",
  maintenance: "maintenance.manage",
  refusals: "fnb.refusals_view",
  licences: "regulatory.licences",
} as const satisfies Partial<Record<WorkArea, PermissionKey>>;

export type LimitedArea = keyof typeof AREA_PERMISSION;

/**
 * The workspace with only the permissions that count at this property (null: at any), for what a
 * screen offers. `limited` says whether the person holds the area's permission but not here.
 */
export function workspaceAt(ws: Workspace, limits: PropertyLimits, locationId: string | null) {
  const limited = (area: LimitedArea) =>
    ws.permissions.has(AREA_PERMISSION[area]) && !limits.covers(area, locationId);
  const without = (Object.keys(AREA_PERMISSION) as LimitedArea[])
    .filter(limited)
    .map((area) => AREA_PERMISSION[area]);
  return { ws: without.length ? withPermissions(ws, { without }) : ws, limited };
}

/** A licence for the whole business belongs to anyone who runs a whole property. */
export function runsLicence(limits: PropertyLimits, locationId: string | null): boolean {
  return locationId === null
    ? limits.covers("whole_property", null)
    : limits.covers("licences", locationId);
}

/** Kinds of department (departments.kind) that do an area's work. */
export const AREA_KINDS: Partial<Record<WorkArea, readonly string[]>> = {
  stock: ["kitchen", "bar"],
  maintenance: ["maintenance"],
  refusals: ["bar", "foh"],
  licences: ["management"],
};

/**
 * The same answer as `PropertyLimits.covers` from what the workspace already says, with no
 * database call; null when only the database knows (several properties, or whether a property
 * has no kitchen, bar or maintenance department at all). For the home, the Overview and the menu.
 */
export function workspaceCovers(
  ws: Pick<
    Workspace,
    "permissions" | "assignedLocationIds" | "departmentKinds" | "wholePropertyLocationIds"
  >,
  area: WorkArea,
  locationId: string | null,
): boolean | null {
  if (ws.permissions.has("locations.access_all")) return true;
  if (locationId !== null && !ws.assignedLocationIds.has(locationId)) return false;
  const whole = ws.permissions.has("departments.access_all")
    ? ws.assignedLocationIds
    : ws.wholePropertyLocationIds;
  if (locationId === null ? whole.size > 0 : whole.has(locationId)) return true;
  if (area === "whole_property" || area === "rota_property") return false;
  const kinds = AREA_KINDS[area];
  if (!kinds) return null;
  if (!kinds.some((k) => ws.departmentKinds.has(k)))
    return area === "stock" || area === "maintenance" ? null : false;
  return locationId === null || ws.assignedLocationIds.size === 1 ? true : null;
}
