import type { WorkspaceLevel } from "@/core/workspace-level";
import type { NavItem } from "./nav-link";
import { isNavItemActive, type NavModel } from "./nav-model";

export type PhoneTabLabels = {
  overview: string;
  briefing: string;
  tasks: string;
  actionCentre: string;
  approvals: string;
  rota: string;
  more: string;
  /** Staff tab set only (see staffPhoneTabs). */
  home?: string;
  myShifts?: string;
  requests?: string;
  clock?: string;
};

/** Every page in the menu, flat (groups, links and single pages). */
function menuPages(model: NavModel): NavItem[] {
  return [
    ...model.entries.flatMap((e) =>
      e.kind === "link" ? [e.item] : e.kind === "group" ? e.items : [],
    ),
    ...model.singles,
  ];
}

/**
 * The staff tab set (workspace level "staff", worked out from permissions and assignments,
 * never role names): Home, then up to three of My shifts, Tasks (or the Action Centre),
 * Requests, Briefing and Clock in, in that order of preference and only when the menu has the
 * page, then More. Staff never get Approvals here (they have nothing to approve).
 */
function staffPhoneTabs(model: NavModel, base: string, labels: PhoneTabLabels): NavItem[] {
  const all = menuPages(model);
  const find = (href: string) => all.find((i) => i.href === `${base}${href}`);
  const tabs: NavItem[] = [];
  const overview = model.pinned[0];
  if (overview) tabs.push({ ...overview, label: labels.home ?? labels.overview, icon: "home" });

  const middle: NavItem[] = [];
  const rota = find("/rota");
  if (rota)
    middle.push({
      href: `${base}/rota/me`,
      label: labels.myShifts ?? labels.rota,
      icon: "rota",
      match: [rota.href],
      exclude: rota.exclude,
    });
  const tasks = find("/tasks");
  const actions = find("/actions");
  if (tasks) middle.push({ href: tasks.href, label: labels.tasks, icon: "tasks" });
  else if (actions)
    middle.push({ href: actions.href, label: labels.actionCentre, icon: "actions" });
  const requests = find("/requests");
  if (requests)
    middle.push({
      href: requests.href,
      label: labels.requests ?? requests.label,
      icon: "requests",
    });
  const briefings = find("/briefings");
  if (briefings) middle.push({ href: briefings.href, label: labels.briefing, icon: "briefings" });
  const clock = find("/clock");
  if (clock) middle.push({ href: clock.href, label: labels.clock ?? clock.label, icon: "clock" });

  tabs.push(...middle.slice(0, 3));
  tabs.push({ href: `${base}/more`, label: labels.more, icon: "more" });
  return tabs;
}

/**
 * The phone bottom bar, derived from the menu so it never offers a page the menu does not:
 * Overview, Briefing (its group's first page, Briefings when they have it), Tasks (or the Action
 * Centre without the Tasks module), a fourth tab and More (everything else). The fourth tab is
 * Approvals (with its count) for anyone who has it in their menu, otherwise Rota when the Rota
 * page is in their menu (frontline staff); with neither there is no fourth tab.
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
  if (overview) tabs.push({ ...overview, label: labels.overview, icon: "home" });

  const briefing = model.entries.find((e) => e.key === "briefing");
  const briefingPages = !briefing
    ? []
    : briefing.kind === "link"
      ? [briefing.item]
      : briefing.kind === "group"
        ? briefing.items
        : [];
  if (briefingPages.length) {
    // The first page is Briefings when they have it. The tab is called "Briefing" only when it
    // opens that page; otherwise it takes its page's own label, so name and destination match.
    const first = briefingPages[0];
    tabs.push({
      href: first.href,
      label: first.href === `${base}/briefings` ? labels.briefing : first.label,
      icon: first.href === `${base}/briefings` ? "briefings" : first.icon,
      match: briefingPages.slice(1).map((i) => i.href),
    });
  }

  const all = menuPages(model);
  const tasks = all.find((i) => i.href === `${base}/tasks`);
  const actions = all.find((i) => i.href === `${base}/actions`);
  if (tasks) tabs.push({ href: tasks.href, label: labels.tasks, icon: "tasks" });
  else if (actions) tabs.push({ href: actions.href, label: labels.actionCentre, icon: "actions" });

  const approvals = all.find((i) => i.href === `${base}/approvals`);
  if (approvals)
    tabs.push({
      href: approvals.href,
      label: labels.approvals,
      icon: "approvals",
      badge: approvals.badge,
      liveBadge: approvals.liveBadge,
    });
  else {
    // Rota keeps its own href, match and exclude rules so its sub-pages (My shifts, Leave, a
    // shift) light it, while Timesheets and Clocking stay with their own menu item.
    const rota = all.find((i) => i.href === `${base}/rota`);
    if (rota) tabs.push({ ...rota, label: labels.rota, icon: "rota" });
  }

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
