import { modulesOfPath } from "./module-paths";
import { MODULE_KEYS, type ModuleKey } from "./modules";
import type { PermissionKey } from "./permissions";

/**
 * What to say when a page does not open (owner, 01/01/2027): whoever can change it is told where, and anyone else to ask
 * their manager. By permission keys, never by the name of a role. It only chooses words. Nothing here knows about records, so
 * it can't say that one exists.
 */
export type OffReason = "off" | "plan" | "department";

export type AccessHelp = {
  base: string;
  /** May change roles (roles.manage), though never their own: role_save. */
  roles: boolean;
  /** Chooses who edits and approves allergen records (allergens.assign). */
  appoints: boolean;
  /** Can open Settings, People. */
  people: boolean;
  /** Modules this person can't use and why, for whoever can change that (modules.manage); null for anyone else. */
  off: Partial<Record<ModuleKey, OffReason>> | null;
};

type Who = {
  organisation: { slug: string };
  permissions: ReadonlySet<PermissionKey>;
  enabledModules: ReadonlySet<ModuleKey>;
  orgModules: ReadonlySet<ModuleKey>;
  grantedModules: ReadonlySet<ModuleKey>;
};

const offReason = (ws: Who, m: ModuleKey): OffReason =>
  ws.orgModules.has(m) ? "department" : ws.grantedModules.has(m) ? "off" : "plan";

export function accessHelp(ws: Who): AccessHelp {
  const can = (k: PermissionKey) => ws.permissions.has(k);
  return {
    base: `/app/${ws.organisation.slug}`,
    roles: can("roles.manage"),
    appoints: can("allergens.assign"),
    people: can("people.view"),
    off: can("modules.manage")
      ? Object.fromEntries(
          MODULE_KEYS.filter((m) => !ws.enabledModules.has(m)).map((m) => [m, offReason(ws, m)]),
        )
      : null,
  };
}

/** `say` is a message under `errors.access`; `link` a button there and the page it opens. */
export type AccessAnswer = {
  say: "manager" | "ownRole" | "allergens" | OffReason;
  module?: ModuleKey;
  link?: { words: "openRoles" | "openPeople" | "openModules"; href: string };
};

/** The answer for modules that are missing; null when none is, or when the person can't change it. */
export function moduleAnswer(
  help: AccessHelp | null,
  needs: readonly ModuleKey[],
): AccessAnswer | null {
  const missing = needs.find((m) => help?.off?.[m]);
  const why = missing && help!.off![missing];
  if (!why) return null;
  const href = `${help!.base}/settings/modules${why === "department" ? "/departments" : ""}`;
  return { say: why, module: missing, link: { words: "openModules", href } };
}

/** The answer for an address that was not found; null keeps "Page not found". */
export function notFoundAnswer(help: AccessHelp | null, pathname: string): AccessAnswer | null {
  if (!help || !pathname.startsWith(`${help.base}/`)) return null;
  return moduleAnswer(help, modulesOfPath(pathname.slice(help.base.length)));
}

/** The answer when the role leaves something out. */
export function roleAnswer(help: AccessHelp | null, allergenRecords = false): AccessAnswer {
  if (allergenRecords && help?.appoints)
    return {
      say: "allergens",
      link: help.people ? { words: "openPeople", href: `${help.base}/settings/people` } : undefined,
    };
  if (help?.roles)
    return { say: "ownRole", link: { words: "openRoles", href: `${help.base}/settings/roles` } };
  return { say: "manager" };
}
