import type { WorkspaceLevel } from "@/core/workspace-level";
import type { NavItem } from "./nav-link";
import { isNavItemActive, type NavModel } from "./nav-model";

export type PhoneTabLabels = {
  overview: string;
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
 * The phone bottom bar, derived from the menu so it never offers a page the menu does not.
 * Managers (approved phone board, owner 12/12/2026): Overview, Today, Approvals (with its count),
 * Rota and More. Today stands for the Briefing group (its other pages light it); without the
 * Today page it is the group's first page under that page's own name. A tab the person does not
 * have lets the next one move up, in the order Today, Approvals, Rota, Tasks (or the Action
 * Centre without the Tasks module), so there are never more than five tabs.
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

  const middle: NavItem[] = [];
  const briefing = model.entries.find((e) => e.key === "briefing");
  // Today is a home tab beside Overview (17/12/2026); on phones it still leads the Briefing tab.
  const pinnedToday = model.pinned.filter((i) => i.href === `${base}/today`);
  const briefingPages = [
    ...pinnedToday,
    ...(!briefing
      ? []
      : briefing.kind === "link"
        ? [briefing.item]
        : briefing.kind === "group"
          ? briefing.items
          : []),
  ];
  if (briefingPages.length) {
    const today = briefingPages.find((i) => i.href === `${base}/today`);
    const first = today ?? briefingPages[0];
    const others = briefingPages.filter((i) => i !== first).map((i) => i.href);
    // The tab's name always matches where it goes: Today, Briefing (for Briefings) or the page's
    // own label.
    const isBriefings = first.href === `${base}/briefings`;
    middle.push({
      href: first.href,
      label: today ? (labels.today ?? today.label) : isBriefings ? labels.briefing : first.label,
      icon: today ? "today" : isBriefings ? "briefings" : first.icon,
      match: others,
    });
  }

  const all = menuPages(model);
  // Since Phase A4 (17/12/2026) My work takes the Approvals tab's place, for approvers: it holds
  // their approvals and carries the one count.
  const approvals = all.find((i) => i.href === `${base}/approvals`);
  const myWork = model.pinned.find((i) => i.href === `${base}/inbox`);
  if (approvals && myWork)
    middle.push({
      href: myWork.href,
      label: labels.myWork ?? labels.approvals,
      icon: "inbox",
      liveBadge: myWork.liveBadge,
      // Approvals are part of My work, so its pages light this tab too.
      match: [approvals.href],
    });
  else if (approvals)
    middle.push({
      href: approvals.href,
      label: labels.approvals,
      icon: "approvals",
      badge: approvals.badge,
    });
  // Rota keeps its own href, match and exclude rules so its sub-pages (My shifts, Leave, a shift)
  // light it, while Timesheets and Clocking stay with their own menu item.
  const rota = all.find((i) => i.href === `${base}/rota`);
  if (rota) middle.push({ ...rota, label: labels.rota, icon: "rota" });
  const tasks = all.find((i) => i.href === `${base}/tasks`);
  const actions = all.find((i) => i.href === `${base}/actions`);
  if (tasks) middle.push({ href: tasks.href, label: labels.tasks, icon: "tasks" });
  else if (actions)
    middle.push({ href: actions.href, label: labels.actionCentre, icon: "actions" });

  tabs.push(...middle.slice(0, 3));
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
