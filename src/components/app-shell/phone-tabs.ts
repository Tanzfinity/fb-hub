import type { WorkspaceLevel } from "@/core/workspace-level";
import type { Menu } from "./menu-map";
import type { NavItem } from "./nav-link";
import { flattenNav, isNavItemActive, type NavModel } from "./nav-model";

/** A button of the bottom bar. `owns`: addresses of other pages that light it. */
export type PhoneTab = NavItem & { owns?: string[] };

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
 * The pages that belong to the Rota button: everything under /rota, and the other pages of the
 * menu's "Rota and time" column (My requests, Team requests, Clock in and out), unless they
 * have a button of their own. A page added to that column joins them by itself.
 */
function rotaPages(menus: readonly Menu[], base: string): string[] {
  const column = menus.find((m) => m.key === "people")?.columns.find((c) => c.key === "rota");
  return [`${base}/rota`, ...(column?.pages ?? []).map((p) => p.href)];
}

/**
 * The staff tab set (workspace level "staff", worked out from permissions and assignments,
 * never role names; owner's minimal staff layout, 18/12/2026, boards ST1–ST5): Today (their
 * home), Rota (their own shifts, with who is on today), Checklists, then Me. When the menu has
 * no Rota or Checklists, Tasks and then Clock move up. Me is always last. Staff never get
 * Approvals here.
 */
function staffPhoneTabs(
  model: NavModel,
  menus: readonly Menu[],
  base: string,
  labels: PhoneTabLabels,
): PhoneTab[] {
  const all = menuPages(model);
  const find = (href: string) => all.find((i) => i.href === `${base}${href}`);
  const tabs: PhoneTab[] = [];
  const overview = model.pinned[0];
  if (overview)
    tabs.push({ ...overview, label: labels.today, icon: "home", match: [`${base}/today`] });

  const middle: PhoneTab[] = [];
  const rota = find("/rota");
  if (rota)
    middle.push({
      href: `${base}/rota/me`,
      label: labels.rota,
      icon: "rota",
      match: [rota.href],
      owns: rotaPages(menus, base),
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
 * the full rota one tap away) and Menu; without the Rota module, no Rota tab. Staff have their own set (`staffPhoneTabs`).
 */
export function phoneTabs(
  model: NavModel,
  /** The person's menus (menu-map.ts): they say which pages belong to Rota. */
  menus: readonly Menu[],
  base: string,
  labels: PhoneTabLabels,
  opts?: { level?: WorkspaceLevel },
): PhoneTab[] {
  if (opts?.level === "staff") return staffPhoneTabs(model, menus, base, labels);
  const tabs: PhoneTab[] = [];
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
  // Rota opens Rota today; the full rota is one tap away.
  const rota = pages.find((i) => i.href === `${base}/rota`);
  if (rota)
    tabs.push({
      href: `${base}/rota/today`,
      label: labels.rota,
      icon: "rota",
      match: [rota.href],
      owns: rotaPages(menus, base),
    });
  tabs.push({ href: `${base}/more`, label: labels.menu, icon: "overview" });
  return tabs;
}

/**
 * The index of the tab to light: the one the page belongs to, or -1 when it belongs to none of them
 * (Stock, Settings, …), so a lit tab always says where you are. The longest address decides, so
 * Team requests (/approvals/requests, a page of the Rota column) is Rota and Approvals is My work;
 * a tab's own address comes before another tab's claim on it.
 */
export function activePhoneTab(tabs: PhoneTab[], pathname: string): number {
  let best = -1;
  let longest = 0;
  tabs.forEach((tab, i) => {
    const claims = [
      ...(isNavItemActive({ ...tab, match: undefined }, pathname) ? [tab.href.length + 0.5] : []),
      ...[...(tab.match ?? []), ...(tab.owns ?? [])]
        .filter((a) => pathname === a || pathname.startsWith(`${a}/`))
        .map((a) => a.length),
    ];
    const claim = Math.max(0, ...claims);
    if (claim > longest) {
      best = i;
      longest = claim;
    }
  });
  return best;
}
