import { isPermissionKey, OWNER_ONLY_TO_GIVE, type PermissionKey } from "./permissions";

/**
 * What the signed-in person may do with each role. These only shape the screens: the database checks the same rules
 * (role_save, private.holds_all_role_permissions(), private.guard_wage_totals()). Pure.
 */
export function roleAccess<
  R extends { id: string; key: string; is_system: boolean; archived_at: string | null },
>(roles: readonly R[], permissionsOf: ReadonlyMap<string, string[]>, held: ReadonlySet<string>) {
  // Whoever holds allergens.assign may appoint the Head Chef without holding the allergen permissions themselves.
  const holds = (k: string) =>
    isPermissionKey(k) &&
    (held.has(k) ||
      (held.has("allergens.assign") && (k === "allergens.manage" || k === "allergens.approve")));
  const keysOf = (r: R) => permissionsOf.get(r.id) ?? [];
  // Full owner access: holding everything the standard owner role holds, whatever your own role is called.
  const owner = roles.find((r) => r.is_system && r.key === "owner");
  const mayGiveOwnerOnly = !!owner && keysOf(owner).length > 0 && keysOf(owner).every(holds);
  return roles.map((r) => {
    const permissionKeys = keysOf(r);
    // holdsAll: you hold every permission of the role (you may edit, archive or restore it).
    const holdsAll = permissionKeys.every(holds);
    const ownerOnly = permissionKeys.some((k) => OWNER_ONLY_TO_GIVE.has(k));
    return {
      ...r,
      permissionKeys,
      holdsAll,
      /** You may give the role to somebody. */
      assignable: !r.archived_at && holdsAll && (!ownerOnly || mayGiveOwnerOnly),
      mayGiveOwnerOnly,
    };
  });
}

/**
 * What a new role takes from the one it starts from: what you hold yourself, and nothing that has to be ticked with
 * its warning in view.
 */
export const copiedPermissions = (
  keys: readonly string[],
  held: ReadonlySet<string>,
): PermissionKey[] =>
  keys.filter(
    (k): k is PermissionKey => isPermissionKey(k) && held.has(k) && !OWNER_ONLY_TO_GIVE.has(k),
  );

/**
 * Whether you may change this tick on a role: you hold the permission, and one that only full owner access can give is
 * open to you if you have that access, or to take it off a role that has it.
 */
export const mayTick = (
  key: string,
  role: { permissionKeys: readonly string[]; mayGiveOwnerOnly: boolean },
  held: ReadonlySet<string>,
) =>
  isPermissionKey(key) &&
  held.has(key) &&
  (!OWNER_ONLY_TO_GIVE.has(key) || role.mayGiveOwnerOnly || role.permissionKeys.includes(key));
