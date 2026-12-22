import type { PermissionKey } from "./permissions";
import type { Workspace } from "./tenancy";

/** Kinds (departments.kind) that own a module's work. Never a department or role name. */
export type DepartmentKind = "events" | "housekeeping" | "reception";

export type DepartmentCover = {
  /** The check itself failed: nothing is covered, and the screen must say so. */
  failed: boolean;
  /**
   * Whether the person does this kind of work at the property (null: at any property). True as
   * well where the property has no department of that kind, so its events or rooms can be run.
   */
  covers: (kind: DepartmentKind, locationId: string | null) => boolean;
  /** The same without that exception: for personal data such as lost-property owners. */
  worksIn: (kind: DepartmentKind, locationId: string) => boolean;
};

type CoverRow = { kind: string; location_id: string; department_absent: boolean };

export function coverFrom(
  source:
    { everything: true } | { whole: ReadonlySet<string> } | { rows: CoverRow[] } | { failed: true },
): DepartmentCover {
  if ("everything" in source) return { failed: false, covers: () => true, worksIn: () => true };
  if ("whole" in source) {
    const { whole } = source;
    return {
      failed: false,
      covers: (_, id) => (id === null ? whole.size > 0 : whole.has(id)),
      worksIn: (_, id) => whole.has(id),
    };
  }
  const rows = "rows" in source ? source.rows : [];
  return {
    failed: "failed" in source,
    covers: (kind, id) =>
      rows.some((r) => r.kind === kind && (id === null || r.location_id === id)),
    worksIn: (kind, id) =>
      rows.some((r) => r.kind === kind && r.location_id === id && !r.department_absent),
  };
}

/** The workspace with some permissions taken away and others added, for what a screen offers. */
export function withPermissions(
  ws: Workspace,
  change: { without: readonly PermissionKey[]; plus?: readonly PermissionKey[] },
): Workspace {
  const permissions = new Set(ws.permissions);
  for (const p of change.without) permissions.delete(p);
  for (const p of change.plus ?? []) permissions.add(p);
  return { ...ws, permissions };
}
