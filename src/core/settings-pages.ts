import { can, type Workspace } from "./tenancy";

export type SettingsPage = { href: string; label: string; exact?: boolean };

type Labels = Record<
  "organisation" | "colours" | "locations" | "people" | "roles" | "modules" | "integrations",
  string
>;

/**
 * The settings pages someone can open, in menu order: the Settings tabs and the jump box (Phase
 * A2) share it. Hiding a page is not a control: each page checks access itself.
 */
export function settingsPages(ws: Workspace, labels: Labels): SettingsPage[] {
  const base = `/app/${ws.organisation.slug}/settings`;
  const items: SettingsPage[] = [{ href: base, label: labels.organisation, exact: true }];
  if (can(ws, "org.manage")) items.push({ href: `${base}/colours`, label: labels.colours });
  if (can(ws, "locations.manage") || can(ws, "org.manage")) {
    items.push({ href: `${base}/locations`, label: labels.locations });
  }
  if (can(ws, "people.view")) items.push({ href: `${base}/people`, label: labels.people });
  if (can(ws, "roles.manage") || can(ws, "people.view")) {
    items.push({ href: `${base}/roles`, label: labels.roles });
  }
  if (can(ws, "modules.manage") || can(ws, "org.manage")) {
    items.push({ href: `${base}/modules`, label: labels.modules });
  }
  if ((ws.enabledModules.has("pms") && can(ws, "pms.manage")) || can(ws, "integrations.manage")) {
    items.push({ href: `${base}/integrations`, label: labels.integrations });
  }
  return items;
}
