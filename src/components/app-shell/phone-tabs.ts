import type { WorkspaceLevel } from "@/core/workspace-level";
import type { NavItem } from "./nav-link";
import { isNavItemActive, type NavModel } from "./nav-model";

export type PhoneTabLabels = {
  overview: string;
  /** The first tab for someone whose home is their department (else `today`). */
  home?: string;
  briefing: string;
  /** The manager set's second tab when the menu has the Today page. */
  today?: string;
  tasks: string;
  actionCentre: string;
  approvals: string;
  /** My work (Phase A4); falls back to `approvals` when not given. */
  myWork?: string;
  rota: string;
  more: string;
  /** Staff tab set only (see staffPhoneTabs). */
  checklists?: string;
  me?: string;
  clock?: string;
};

/** Every page in the menu, flat (groups, links and single pages). */
export function menuPages(model: NavModel): NavItem[] {
  return [
    ...model.entries.flatMap((e) =>
      e.kind === "link" ? [e.item] : e.kind === "group" ? e.items : [],
    ),
    ...model.singles,
  ];
}

/**
 * The staff tab set (workspace level "staff", worked out from permissions and assignments,
 * never role names; owner's minimal staff layout, 18/12/2026, boards ST1–ST5): Today (their
 * home), Rota (their own shifts, with who is on today), Checklists, then Me. When the menu has
 * no Rota or Checklists, Tasks and then Clock move up. Me is always last and is the home of
 * every other page (requests, hours, procedures, settings and All pages), so it lights for any
 * page without a tab. Staff never get Approvals here.
 */
function staffPhoneTabs(model: NavModel, base: string, labels: PhoneTabLabels): NavItem[] {
  const all = menuPages(model);
  const find = (href: string) => all.find((i) => i.href === `${base}${href}`);
  const tabs: NavItem[] = [];
  const overview = model.pinned[0];
  if (overview) tabs.push({ ...overview, label: labels.today ?? labels.overview, icon: "home" });

  const middle: NavItem[] = [];
  const rota = find("/rota");
  if (rota)
    middle.push({
      href: `${base}/rota/me`,
      label: labels.rota,
      icon: "rota",
      match: [rota.href],
      exclude: rota.exclude,
    });
  const checklists = find("/checklists");
  if (checklists)
    middle.push({
      href: checklists.href,
      label: labels.checklists ?? checklists.label,
      icon: "checklists",
    });
  const tasks = find("/tasks");
  if (tasks) middle.push({ href: tasks.href, label: labels.tasks, icon: "tasks" });
  const clock = find("/clock");
  if (clock) middle.push({ href: clock.href, label: labels.clock ?? clock.label, icon: "clock" });

  tabs.push(...middle.slice(0, 2));
  tabs.push({ href: `${base}/me`, label: labels.me ?? labels.more, icon: "profile" });
  return tabs;
}

/**
 * The phone bottom bar, derived from the menu so it never offers a page the menu does not.
 * Managers (minimal manager phone, boards MP1-MP5, owner approved 18/12/2026): Today (the home,
 * the Overview page's phone screen), Approvals (with its count, where approvals are decided in
 * one tap), Rota (Rota today, with the full rota one tap away) and More. A tab the person does
 * not have lets the next one move up, in the order Approvals, Rota, Tasks (or the Action Centre
 * without the Tasks module), so there are never more than four tabs. Briefings, the Today page
 * and My work are in More. Staff have their own set (`staffPhoneTabs`).
 */
export function phoneTabs(
  model: NavModel,
  base: string,
  labels: PhoneTabLabels,
  opts?: { level?: WorkspaceLevel },
): NavItem[] {
  if (opts?.level === "staff") return staffPhoneTabs(model, base, labels);
  const tabs: NavItem[] = [];
  const overview = model.pinned[0];
  if (overview)
    tabs.push({ ...overview, label: labels.home ?? labels.today ?? labels.overview, icon: "home" });

  const middle: NavItem[] = [];
  const all = menuPages(model);
  const approvals = all.find((i) => i.href === `${base}/approvals`);
  if (approvals) middle.push({ ...approvals, label: labels.approvals, icon: "approvals" });
  // Rota opens Rota today; the rota item's own match and exclude rules still apply, so its
  // sub-pages (the full rota, My shifts, Leave, a shift) light it, while Timesheets and Clocking
  // stay with their own menu item.
  const rota = all.find((i) => i.href === `${base}/rota`);
  if (rota)
    middle.push({
      ...rota,
      href: `${base}/rota/today`,
      label: labels.rota,
      icon: "rota",
      match: [rota.href, ...(rota.match ?? [])],
    });
  const tasks = all.find((i) => i.href === `${base}/tasks`);
  const actions = all.find((i) => i.href === `${base}/actions`);
  if (tasks) middle.push({ href: tasks.href, label: labels.tasks, icon: "tasks" });
  else if (actions)
    middle.push({ href: actions.href, label: labels.actionCentre, icon: "actions" });

  tabs.push(...middle.slice(0, 2));
  tabs.push({ href: `${base}/more`, label: labels.more, icon: "more" });
  return tabs;
}

/**
 * The index of the tab to light: the tab owning the page, or More (the last tab) for any
 * other workspace page, so one tab is always lit inside the workspace. -1 outside it.
 */
export function activePhoneTab(tabs: NavItem[], pathname: string): number {
  const own = tabs.findIndex((t) => isNavItemActive(t, pathname));
  if (own >= 0) return own;
  const home = tabs[0]?.href;
  return home && (pathname === home || pathname.startsWith(`${home}/`)) ? tabs.length - 1 : -1;
}
