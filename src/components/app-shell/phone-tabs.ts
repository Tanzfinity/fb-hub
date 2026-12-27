import type { WorkspaceLevel } from "@/core/workspace-level";
import type { NavItem } from "./nav-link";
import { flattenNav, isNavItemActive, type NavModel } from "./nav-model";

export type PhoneTabLabels = {
  home: string;
  myWork: string;
  rota: string;
  menu: string;
  /** The staff set only (see staffPhoneTabs). */
  today: string;
  checklists: string;
  tasks: string;
  clock: string;
  me: string;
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
  if (overview) tabs.push({ ...overview, label: labels.today, icon: "home" });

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
      label: labels.checklists,
      icon: "checklists",
    });
  const tasks = find("/tasks");
  if (tasks) middle.push({ href: tasks.href, label: labels.tasks, icon: "tasks" });
  const clock = find("/clock");
  if (clock) middle.push({ href: clock.href, label: labels.clock, icon: "clock" });

  tabs.push(...middle.slice(0, 2));
  tabs.push({ href: `${base}/me`, label: labels.me, icon: "profile" });
  return tabs;
}

/**
 * The phone bottom bar, derived from the menu so it never offers a page the menu does not.
 * Managers (design 2026-12-23, section 4): Home, My work with its number, Rota (Rota today, with
 * the full rota one tap away) and Menu; without the Rota module, no Rota tab. Pages that belong
 * to Home or My work light those tabs. Staff have their own set (`staffPhoneTabs`).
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
    tabs.push({
      ...overview,
      label: labels.home,
      icon: "home",
      match: [...(overview.match ?? []), `${base}/today`],
    });
  const pages = flattenNav(model);
  const work = pages.find((i) => i.href === `${base}/inbox`);
  if (work)
    tabs.push({
      ...work,
      label: labels.myWork,
      match: [`${base}/approvals`, `${base}/actions`, `${base}/notifications`],
    });
  // Rota opens Rota today; the rota item's own match and exclude rules still apply, so its
  // sub-pages (the full rota, My shifts, Leave, a shift) light it, while Timesheets and Clocking
  // stay with their own menu item.
  const rota = pages.find((i) => i.href === `${base}/rota`);
  if (rota)
    tabs.push({
      ...rota,
      href: `${base}/rota/today`,
      label: labels.rota,
      icon: "rota",
      match: [rota.href, ...(rota.match ?? [])],
    });
  tabs.push({ href: `${base}/more`, label: labels.menu, icon: "overview" });
  return tabs;
}

/**
 * The index of the tab to light: the tab owning the page, or the last tab (Menu, or Me for staff) for any
 * other workspace page, so one tab is always lit inside the workspace. -1 outside it.
 */
export function activePhoneTab(tabs: NavItem[], pathname: string): number {
  const own = tabs.findIndex((t) => isNavItemActive(t, pathname));
  if (own >= 0) return own;
  const home = tabs[0]?.href;
  return home && (pathname === home || pathname.startsWith(`${home}/`)) ? tabs.length - 1 : -1;
}
